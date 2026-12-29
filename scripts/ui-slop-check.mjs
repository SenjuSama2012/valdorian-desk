#!/usr/bin/env node
// Zero-dependency deterministic UI/UX & Motion Hard No-Go gate for Grill with Senju.
//
// Usage:
//   node scripts/ui-slop-check.mjs [--repo <dir>] [--full-tree | --staged | --diff <ref>] [--json] [--allow-external-fonts] [--help]
//
// Exit codes:
//   0 - zero Hard No-Go violations (warnings allowed; 0 UI files scanned exits 0)
//   1 - one or more Hard No-Go violations (fail closed)
//   2 - invalid CLI args, invalid --diff ref, corrupt/oversized/symlink config, git error, or ENOBUFS

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const MAX_BUFFER = 64 * 1024 * 1024;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_CONFIG_BYTES = 64 * 1024;
const MAX_IGNORE_PATHS = 256;
const MAX_WALK_DEPTH = 32;

const SCANNED_EXTS = new Set([
  ".html",
  ".htm",
  ".css",
  ".scss",
  ".jsx",
  ".tsx",
  ".vue",
  ".svelte",
  ".qml",
]);

const DEF_EXTS = new Set([
  ".css",
  ".scss",
  ".html",
  ".htm",
  ".vue",
  ".svelte",
  ".jsx",
  ".tsx",
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".mts",
  ".cts",
]);

const TAILWIND_BARE_SELECTORS = new Set([
  "*",
  "html",
  "body",
  "button",
  "input",
  "textarea",
  "select",
  "a",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "ul",
  "ol",
  "li",
]);

const TAILWIND_RESET_PROP_RE =
  /(?<![-\w])(?:margin(?:-[a-z]+)?|padding(?:-[a-z]+)?|color|background(?:-color)?|font(?:-size|-family)?|border(?:-[a-z]+)?|line-height|box-sizing|display)\s*:/i;

const TAILWIND_IMPORT_RE =
  /@import\s+(?:url\(\s*)?["']tailwindcss["']/i;

const BATCH_MAX_BYTES = 48 * 1024 * 1024;
const BATCH_SHA_RE = /^[0-9a-f]{40,64}$/i;

const SKIP_SEGMENTS = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  ".next",
  ".nuxt",
  "coverage",
  "vendor",
]);

const HOME_DIR = os.homedir();

function redactHomePaths(input) {
  let out = String(input ?? "");
  if (HOME_DIR && HOME_DIR.length > 1) {
    out = out.split(HOME_DIR).join("~");
  }
  out = out.replace(/\/(?:home|Users)\/[A-Za-z0-9._-]+\//g, "~/");
  out = out.replace(/[A-Za-z]:\\Users\\[A-Za-z0-9._-]+\\/g, "~\\");
  return out;
}

function writeOut(text) {
  process.stdout.write(redactHomePaths(text));
}

function writeErr(text) {
  process.stderr.write(redactHomePaths(text));
}

function usage(exitCode = 0) {
  const msg =
    "usage: node scripts/ui-slop-check.mjs [--repo <dir>] [--full-tree | --staged | --diff <ref>] [--json] [--allow-external-fonts] [--help]\n";
  if (exitCode === 0) writeOut(msg);
  else writeErr(msg);
  process.exit(exitCode);
}

function die(msg, code = 2) {
  writeErr("ui-slop-check error: " + msg + "\n");
  process.exit(code);
}

function parseArgs(argv) {
  const opts = {
    repo: process.cwd(),
    mode: "default",
    diffRef: null,
    json: false,
    allowExternalFonts: false,
  };
  let modeCount = 0;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      usage(0);
    } else if (arg === "--full-tree") {
      opts.mode = "full-tree";
      modeCount++;
    } else if (arg === "--staged") {
      opts.mode = "staged";
      modeCount++;
    } else if (arg === "--diff") {
      if (i + 1 >= argv.length) die("--diff requires a git ref");
      const val = argv[++i];
      if (!val || val.startsWith("-")) die("--diff ref cannot be empty or start with '-'");
      opts.mode = "diff";
      opts.diffRef = val;
      modeCount++;
    } else if (arg === "--repo") {
      if (i + 1 >= argv.length) die("--repo requires a directory");
      const val = argv[++i];
      if (!val || val.startsWith("-")) die("--repo directory cannot be empty or start with '-'");
      opts.repo = path.resolve(val);
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--allow-external-fonts") {
      opts.allowExternalFonts = true;
    } else {
      die("unknown argument: " + arg);
    }
  }

  if (modeCount > 1) {
    die("--full-tree, --staged, and --diff are mutually exclusive");
  }

  return opts;
}

function runGit(cwd, args, { allowFail = false, encoding = "utf8" } = {}) {
  try {
    return execFileSync("git", args, {
      cwd,
      maxBuffer: MAX_BUFFER,
      encoding,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    if (err && err.code === "ENOBUFS") {
      die("git output exceeded 64 MiB maxBuffer for: git " + args.join(" "), 2);
    }
    if (allowFail) return null;
    const stderr = err && err.stderr ? String(err.stderr).trim() : String((err && err.message) || err);
    die("git " + args[0] + " failed: " + stderr, 2);
  }
}

function resolveGitToplevel(dir) {
  const inside = runGit(dir, ["rev-parse", "--is-inside-work-tree"], { allowFail: true });
  if (!inside || inside.trim() !== "true") return null;
  const top = runGit(dir, ["rev-parse", "--show-toplevel"], { allowFail: true });
  if (!top) return null;
  return path.resolve(top.trim());
}

function isBinaryBuffer(buf) {
  const len = Math.min(buf.length, 8192);
  for (let i = 0; i < len; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function normalizeRelPath(p) {
  return p.split(path.sep).join("/");
}

function shouldSkipPath(rel, ignorePaths, extSet = SCANNED_EXTS, isDefIndex = false) {
  if (!rel) return true;
  const segments = rel.split("/");
  if (segments[0] === "skills") return true;
  for (const seg of segments) {
    if (SKIP_SEGMENTS.has(seg)) return true;
  }
  const lower = rel.toLowerCase();
  if (lower.endsWith(".min.css") || lower.endsWith(".min.js") || lower.endsWith(".md")) {
    return true;
  }
  if (isDefIndex) {
    const base = segments[segments.length - 1].toLowerCase();
    if (lower.endsWith(".d.ts") || /\.test\.[^.]+$/.test(base) || /\.spec\.[^.]+$/.test(base)) {
      return true;
    }
  }
  const ext = path.extname(lower);
  if (!extSet.has(ext)) return true;

  for (const ign of ignorePaths) {
    if (rel === ign || rel.startsWith(ign + "/")) return true;
  }
  return false;
}

function loadConfig(repoRoot) {
  const cfgPath = path.join(repoRoot, ".senju-ui-check.json");
  let st;
  try {
    st = fs.lstatSync(cfgPath);
  } catch (err) {
    if (err && err.code === "ENOENT") {
      return { allowExternalFonts: false, ignorePaths: [] };
    }
    die("unable to stat .senju-ui-check.json: " + (err.code || err.message), 2);
  }

  if (st.isSymbolicLink() || !st.isFile()) {
    die(".senju-ui-check.json must be a regular non-symlink file", 2);
  }
  if (st.size > MAX_CONFIG_BYTES) {
    die(".senju-ui-check.json exceeds 64 KiB cap", 2);
  }

  let raw;
  try {
    raw = fs.readFileSync(cfgPath, "utf8");
  } catch (err) {
    die("unable to read .senju-ui-check.json: " + (err.code || err.message), 2);
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    die("malformed JSON in .senju-ui-check.json", 2);
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    die(".senju-ui-check.json must contain a plain JSON object", 2);
  }

  const allowedKeys = new Set(["allowExternalFonts", "ignorePaths"]);
  const forbiddenKeys = new Set(["__proto__", "constructor", "prototype"]);
  for (const key of Object.getOwnPropertyNames(parsed)) {
    if (forbiddenKeys.has(key) || !allowedKeys.has(key)) {
      die("disallowed key in .senju-ui-check.json: " + key, 2);
    }
  }

  let allowExternalFonts = false;
  if (Object.prototype.hasOwnProperty.call(parsed, "allowExternalFonts")) {
    if (typeof parsed.allowExternalFonts !== "boolean") {
      die(".senju-ui-check.json allowExternalFonts must be a boolean", 2);
    }
    allowExternalFonts = parsed.allowExternalFonts;
  }

  const ignorePaths = [];
  if (Object.prototype.hasOwnProperty.call(parsed, "ignorePaths")) {
    if (!Array.isArray(parsed.ignorePaths)) {
      die(".senju-ui-check.json ignorePaths must be an array of strings", 2);
    }
    if (parsed.ignorePaths.length > MAX_IGNORE_PATHS) {
      die(".senju-ui-check.json ignorePaths exceeds max " + MAX_IGNORE_PATHS + " entries", 2);
    }
    for (const entry of parsed.ignorePaths) {
      if (typeof entry !== "string" || entry.trim().length === 0) {
        die("invalid empty ignorePaths entry in .senju-ui-check.json", 2);
      }
      if (entry.includes("\0") || entry.includes("\\") || entry.startsWith("/")) {
        die("invalid ignorePaths entry in .senju-ui-check.json: " + entry, 2);
      }
      const norm = entry.endsWith("/") ? entry.slice(0, -1) : entry;
      if (!norm) {
        die("invalid ignorePaths entry in .senju-ui-check.json: " + entry, 2);
      }
      const segs = norm.split("/");
      for (const seg of segs) {
        if (seg === "" || seg === "." || seg === "..") {
          die("invalid path segment in .senju-ui-check.json ignorePaths: " + entry, 2);
        }
      }
      ignorePaths.push(norm);
    }
  }

  return { allowExternalFonts, ignorePaths };
}

function readContainedDiskFile(realRepo, rel, warnings) {
  const segs = rel.split("/");
  let cur = realRepo;
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    if (!seg || seg === "." || seg === "..") return null;
    cur = path.join(cur, seg);
    let st;
    try {
      st = fs.lstatSync(cur);
    } catch {
      return null;
    }
    if (st.isSymbolicLink()) return null;
    if (i === segs.length - 1) {
      if (!st.isFile()) return null;
      if (st.size > MAX_FILE_BYTES) {
        warnings.push({
          rule: "file-size-skip",
          file: rel,
          line: 1,
          message: "Skipped file larger than 2 MiB.",
        });
        return null;
      }
    } else if (!st.isDirectory()) {
      return null;
    }
  }

  let realTarget;
  try {
    realTarget = fs.realpathSync(cur);
  } catch {
    return null;
  }
  if (!realTarget.startsWith(realRepo + path.sep)) return null;

  let buf;
  try {
    buf = fs.readFileSync(realTarget);
  } catch {
    return null;
  }
  if (buf.length > MAX_FILE_BYTES) {
    warnings.push({
      rule: "file-size-skip",
      file: rel,
      line: 1,
      message: "Skipped file larger than 2 MiB.",
    });
    return null;
  }
  if (isBinaryBuffer(buf)) return null;
  return buf.toString("utf8");
}

function walkNonGitTree(realRepo, ignorePaths, extSet = SCANNED_EXTS, isDefIndex = false) {
  const rels = [];
  function walk(dir, relPrefix, depth) {
    if (depth > MAX_WALK_DEPTH) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const name = ent.name;
      if (ent.isSymbolicLink()) continue;
      const rel = relPrefix ? relPrefix + "/" + name : name;
      if (ent.isDirectory()) {
        if (SKIP_SEGMENTS.has(name)) continue;
        if (!relPrefix && name === "skills") continue;
        if (ignorePaths.some((ign) => rel === ign || rel.startsWith(ign + "/"))) continue;
        walk(path.join(dir, name), rel, depth + 1);
      } else if (ent.isFile()) {
        if (!shouldSkipPath(rel, ignorePaths, extSet, isDefIndex)) {
          rels.push(rel);
        }
      }
    }
  }
  walk(realRepo, "", 0);
  rels.sort();
  return rels;
}

function collectFiles(opts, repoRoot, isGitRepo, config, warnings) {
  const files = [];
  const indexMap = new Map();
  const treeMap = new Map();
  const realRepo = fs.realpathSync(repoRoot);

  if (opts.mode === "default") {
    if (!isGitRepo) {
      die("default mode requires a git repository; pass --full-tree for non-git directories", 2);
    }
    const raw = runGit(repoRoot, ["status", "--porcelain", "-z", "-uall"], { encoding: "utf8" });
    const parts = raw.split("\0");
    const seen = new Set();
    for (let i = 0; i < parts.length; i++) {
      const rec = parts[i];
      if (!rec) continue;
      if (rec.length < 4) continue;
      const x = rec[0];
      const y = rec[1];
      const filePath = rec.slice(3);
      if (x === "R" || x === "C" || y === "R" || y === "C") {
        i++; // consume old-path entry
      }
      if (x === "D" || y === "D") continue;
      const rel = normalizeRelPath(filePath);
      if (seen.has(rel) || shouldSkipPath(rel, config.ignorePaths)) continue;
      seen.add(rel);
      const content = readContainedDiskFile(realRepo, rel, warnings);
      if (content !== null) files.push({ rel, content });
    }
    return { files, indexMap, treeMap };
  }

  if (opts.mode === "staged") {
    if (!isGitRepo) die("--staged requires a git repository", 2);
    const stagedRaw = runGit(repoRoot, ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"], {
      encoding: "utf8",
    });
    const stagedPaths = stagedRaw.split("\0").filter(Boolean).map(normalizeRelPath);
    if (stagedPaths.length === 0) return { files, indexMap, treeMap };

    const indexRaw = runGit(repoRoot, ["--literal-pathspecs", "ls-files", "-s", "-z"], { encoding: "utf8" });
    for (const entry of indexRaw.split("\0")) {
      if (!entry) continue;
      const tab = entry.indexOf("\t");
      if (tab === -1) continue;
      const meta = entry.slice(0, tab).split(/\s+/);
      const p = normalizeRelPath(entry.slice(tab + 1));
      if (meta.length >= 3) {
        const mode = meta[0];
        const sha = meta[1];
        const stage = meta[2];
        if (stage === "0" || !indexMap.has(p)) {
          indexMap.set(p, { mode, sha });
        }
      }
    }

    for (const rel of stagedPaths) {
      if (shouldSkipPath(rel, config.ignorePaths)) continue;
      const meta = indexMap.get(rel);
      if (!meta) continue;
      if (meta.mode === "120000" || meta.mode === "160000") continue;
      if (!BATCH_SHA_RE.test(meta.sha)) continue;
      const sizeStr = runGit(repoRoot, ["cat-file", "-s", meta.sha], { encoding: "utf8" }).trim();
      const size = Number(sizeStr);
      if (!Number.isFinite(size) || size > MAX_FILE_BYTES) {
        warnings.push({
          rule: "file-size-skip",
          file: rel,
          line: 1,
          message: "Skipped staged blob larger than 2 MiB.",
        });
        continue;
      }
      const buf = runGit(repoRoot, ["cat-file", "blob", meta.sha], { encoding: "buffer" });
      if (isBinaryBuffer(buf)) continue;
      files.push({ rel, content: buf.toString("utf8") });
    }
    return { files, indexMap, treeMap };
  }

  if (opts.mode === "diff") {
    if (!isGitRepo) die("--diff requires a git repository", 2);
    const resolvedSha = runGit(
      repoRoot,
      ["rev-parse", "--verify", "--end-of-options", opts.diffRef + "^{commit}"],
      { encoding: "utf8" }
    ).trim();
    const diffRaw = runGit(
      repoRoot,
      ["diff", "--name-only", "--diff-filter=ACMR", "-z", resolvedSha + "...HEAD"],
      { encoding: "utf8" }
    );
    const diffPaths = diffRaw.split("\0").filter(Boolean).map(normalizeRelPath);
    if (diffPaths.length === 0) return { files, indexMap, treeMap };

    const treeRaw = runGit(repoRoot, ["--literal-pathspecs", "ls-tree", "-r", "-l", "-z", "HEAD"], {
      encoding: "utf8",
    });
    for (const entry of treeRaw.split("\0")) {
      if (!entry) continue;
      const tab = entry.indexOf("\t");
      if (tab === -1) continue;
      const meta = entry.slice(0, tab).trim().split(/\s+/);
      const p = normalizeRelPath(entry.slice(tab + 1));
      if (meta.length >= 4) {
        treeMap.set(p, { mode: meta[0], type: meta[1], sha: meta[2], size: Number(meta[3]) });
      }
    }

    for (const rel of diffPaths) {
      if (shouldSkipPath(rel, config.ignorePaths)) continue;
      const meta = treeMap.get(rel);
      if (!meta || meta.type !== "blob") continue;
      if (meta.mode === "120000" || meta.mode === "160000") continue;
      if (!BATCH_SHA_RE.test(meta.sha)) continue;
      if (!Number.isFinite(meta.size) || meta.size > MAX_FILE_BYTES) {
        warnings.push({
          rule: "file-size-skip",
          file: rel,
          line: 1,
          message: "Skipped committed blob larger than 2 MiB.",
        });
        continue;
      }
      const buf = runGit(repoRoot, ["cat-file", "blob", meta.sha], { encoding: "buffer" });
      if (isBinaryBuffer(buf)) continue;
      files.push({ rel, content: buf.toString("utf8") });
    }
    return { files, indexMap, treeMap };
  }

  // --full-tree
  let rels;
  if (isGitRepo) {
    const lsRaw = runGit(repoRoot, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
      encoding: "utf8",
    });
    const set = new Set();
    for (const rawPath of lsRaw.split("\0")) {
      if (!rawPath) continue;
      const rel = normalizeRelPath(rawPath);
      if (!shouldSkipPath(rel, config.ignorePaths)) set.add(rel);
    }
    rels = Array.from(set).sort();
  } else {
    rels = walkNonGitTree(realRepo, config.ignorePaths);
  }

  for (const rel of rels) {
    const content = readContainedDiskFile(realRepo, rel, warnings);
    if (content !== null) files.push({ rel, content });
  }
  return { files, indexMap, treeMap };
}

// --- Linear-time Extension-Aware Comment Masking ---

function maskSpacesPreservingNewlines(str, start, end, out) {
  for (let i = start; i < end; i++) {
    out.push(str[i] === "\n" ? "\n" : " ");
  }
}

function maskCssComments(src, allowLineComments) {
  const out = [];
  const n = src.length;
  let i = 0;
  let quote = null;
  let inUrl = false;

  while (i < n) {
    const ch = src[i];
    const next = i + 1 < n ? src[i + 1] : "";

    if (quote) {
      out.push(ch);
      if (ch === "\\" && i + 1 < n) {
        out.push(src[i + 1]);
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i++;
      continue;
    }

    if (inUrl) {
      out.push(ch);
      if (ch === ")") inUrl = false;
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      out.push(ch);
      i++;
      continue;
    }

    if (
      allowLineComments &&
      (ch === "u" || ch === "U") &&
      (i === 0 || !/[A-Za-z0-9_-]/.test(src[i - 1])) &&
      /^url\s*\(/i.test(src.slice(i, i + 16))
    ) {
      const m = /^url\s*\(/i.exec(src.slice(i, i + 16));
      const matched = m[0];
      out.push(matched);
      i += matched.length;
      inUrl = true;
      continue;
    }

    if (ch === "/" && next === "*") {
      const close = src.indexOf("*/", i + 2);
      const end = close === -1 ? n : close + 2;
      maskSpacesPreservingNewlines(src, i, end, out);
      i = end;
      continue;
    }

    if (allowLineComments && ch === "/" && next === "/" && (i === 0 || src[i - 1] !== ":")) {
      const nl = src.indexOf("\n", i + 2);
      const end = nl === -1 ? n : nl;
      maskSpacesPreservingNewlines(src, i, end, out);
      i = end;
      continue;
    }

    out.push(ch);
    i++;
  }
  return out.join("");
}

function maskJsComments(src, resetSingleQuoteOnNewline) {
  const out = [];
  const n = src.length;
  let i = 0;
  let quote = null;

  while (i < n) {
    const ch = src[i];
    const next = i + 1 < n ? src[i + 1] : "";

    if (quote) {
      out.push(ch);
      if (ch === "\\" && i + 1 < n) {
        out.push(src[i + 1]);
        i += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
      } else if (resetSingleQuoteOnNewline && quote === "'" && ch === "\n") {
        quote = null;
      }
      i++;
      continue;
    }

    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      out.push(ch);
      i++;
      continue;
    }

    if (ch === "/" && next === "*") {
      const close = src.indexOf("*/", i + 2);
      const end = close === -1 ? n : close + 2;
      maskSpacesPreservingNewlines(src, i, end, out);
      i = end;
      continue;
    }

    if (ch === "/" && next === "/") {
      const nl = src.indexOf("\n", i + 2);
      const end = nl === -1 ? n : nl;
      maskSpacesPreservingNewlines(src, i, end, out);
      i = end;
      continue;
    }

    out.push(ch);
    i++;
  }
  return out.join("");
}

function maskMarkupAndExtractStyles(src) {
  const out = [];
  const styleBlocks = [];
  const n = src.length;
  let i = 0;

  while (i < n) {
    if (src.startsWith("<!--", i)) {
      const close = src.indexOf("-->", i + 4);
      const end = close === -1 ? n : close + 3;
      maskSpacesPreservingNewlines(src, i, end, out);
      i = end;
      continue;
    }

    if (src[i] === "<") {
      const slice = src.slice(i, Math.min(n, i + 512));
      const styleOpen = /^<style\b[^>]{0,256}>/i.exec(slice);
      if (styleOpen) {
        const tag = styleOpen[0];
        out.push(tag);
        const contentStart = i + tag.length;
        const rest = src.slice(contentStart);
        const closeMatch = /<\/style\s*>/i.exec(rest);
        const contentEnd = closeMatch ? contentStart + closeMatch.index : n;
        const maskedInner = maskCssComments(src.slice(contentStart, contentEnd), false);
        out.push(maskedInner);
        styleBlocks.push({ text: maskedInner, offset: contentStart });
        if (closeMatch) {
          out.push(closeMatch[0]);
          i = contentEnd + closeMatch[0].length;
        } else {
          i = n;
        }
        continue;
      }

      const scriptOpen = /^<script\b[^>]{0,256}>/i.exec(slice);
      if (scriptOpen) {
        const tag = scriptOpen[0];
        out.push(tag);
        const contentStart = i + tag.length;
        const rest = src.slice(contentStart);
        const closeMatch = /<\/script\s*>/i.exec(rest);
        const contentEnd = closeMatch ? contentStart + closeMatch.index : n;
        const maskedInner = maskJsComments(src.slice(contentStart, contentEnd), false);
        out.push(maskedInner);
        if (closeMatch) {
          out.push(closeMatch[0]);
          i = contentEnd + closeMatch[0].length;
        } else {
          i = n;
        }
        continue;
      }
    }

    out.push(src[i]);
    i++;
  }

  return { masked: out.join(""), styleBlocks };
}

function buildLineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n") starts.push(i + 1);
  }
  return starts;
}

function lineNumberAt(lineStarts, offset) {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineStarts[mid] <= offset) lo = mid + 1;
    else hi = mid - 1;
  }
  return hi + 1;
}

function scanBalanced(text, openIdx, openCh, closeCh, maxLen) {
  const limit = Math.min(text.length, openIdx + maxLen);
  let depth = 0;
  let quote = null;
  for (let i = openIdx; i < limit; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\" && i + 1 < limit) {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === openCh) depth++;
    else if (ch === closeCh) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function scanBalancedBraces(text, openBraceIdx, maxLen) {
  return scanBalanced(text, openBraceIdx, "{", "}", maxLen);
}

function scanBalancedParens(text, openParenIdx, maxLen) {
  return scanBalanced(text, openParenIdx, "(", ")", maxLen);
}

function scanBalancedOpeningTag(text, ltIdx, maxLen) {
  const limit = Math.min(text.length, ltIdx + maxLen);
  let quote = null;
  let braceDepth = 0;
  for (let i = ltIdx + 1; i < limit; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\" && i + 1 < limit) {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "{") {
      braceDepth++;
      continue;
    }
    if (ch === "}" && braceDepth > 0) {
      braceDepth--;
      continue;
    }
    if (ch === ">" && braceDepth === 0) {
      return i;
    }
  }
  return -1;
}

function scanCssRules(styleText, baseOffset, callback) {
  const n = styleText.length;
  let headerStart = 0;
  let i = 0;
  let quote = null;

  while (i < n) {
    const ch = styleText[i];
    if (quote) {
      if (ch === "\\" && i + 1 < n) {
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      i++;
      continue;
    }
    if (ch === ";") {
      headerStart = i + 1;
      i++;
      continue;
    }
    if (ch === "}") {
      headerStart = i + 1;
      i++;
      continue;
    }
    if (ch === "{") {
      const rawHeader = styleText.slice(Math.max(headerStart, i - 1024), i);
      const headerTrim = rawHeader.trim();
      const leadingWs = rawHeader.length - rawHeader.trimStart().length;
      const headerOffset = baseOffset + (i - rawHeader.length) + leadingWs;

      // For nested at-rules (@media, @supports, @layer, @container), keep scanning inside their block.
      if (headerTrim.startsWith("@")) {
        headerStart = i + 1;
        i++;
        continue;
      }

      const closeIdx = scanBalancedBraces(styleText, i, 4096);
      const bodyEnd = closeIdx === -1 ? Math.min(n, i + 4096) : closeIdx;
      const body = styleText.slice(i + 1, bodyEnd);
      const bodyOffset = baseOffset + i + 1;
      callback({
        header: headerTrim,
        headerOffset,
        body,
        bodyOffset,
      });
      if (body.includes("{")) {
        scanCssRules(body, bodyOffset, callback);
      }
      if (closeIdx !== -1) {
        headerStart = closeIdx + 1;
        i = closeIdx + 1;
      } else {
        headerStart = i + 1;
        i++;
      }
      continue;
    }
    i++;
  }
}

function hasStandaloneUniversalSelector(header) {
  const selectors = header.split(",");
  for (const sel of selectors) {
    if (sel.trim() === "*") return true;
  }
  return false;
}

function hasTopLevelTailwindImport(maskedCss) {
  const n = maskedCss.length;
  let depth = 0;
  let quote = null;
  let stmtStart = 0;
  for (let i = 0; i < n; i++) {
    const ch = maskedCss[i];
    if (quote) {
      if (ch === "\\" && i + 1 < n) {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "{") {
      depth++;
      continue;
    }
    if (ch === "}") {
      if (depth > 0) depth--;
      if (depth === 0) stmtStart = i + 1;
      continue;
    }
    if (depth === 0 && ch === ";") {
      const stmt = maskedCss.slice(stmtStart, i).trim();
      if (/^@import\s/i.test(stmt) && TAILWIND_IMPORT_RE.test(stmt)) {
        return true;
      }
      stmtStart = i + 1;
    }
  }
  if (depth === 0 && stmtStart < n) {
    const stmt = maskedCss.slice(stmtStart).trim();
    if (/^@import\s/i.test(stmt) && TAILWIND_IMPORT_RE.test(stmt)) {
      return true;
    }
  }
  return false;
}

function stripQuotedStringsForResetCheck(decl) {
  let out = "";
  let quote = null;
  for (let i = 0; i < decl.length; i++) {
    const ch = decl[i];
    if (quote) {
      if (ch === "\\" && i + 1 < decl.length) {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      out += " ";
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += " ";
      continue;
    }
    out += ch;
  }
  return out;
}

function isBareBaseSelector(header) {
  const parts = header.split(",");
  for (const rawPart of parts) {
    const tok = rawPart.trim().toLowerCase();
    if (TAILWIND_BARE_SELECTORS.has(tok)) return true;
  }
  return false;
}

function checkUnlayeredTailwindResets(maskedCss, addHard) {
  if (!hasTopLevelTailwindImport(maskedCss)) return;
  const n = maskedCss.length;
  const stack = [];
  let quote = null;
  let segStart = 0;

  const topFrame = () => (stack.length > 0 ? stack[stack.length - 1] : null);

  for (let i = 0; i < n; i++) {
    const ch = maskedCss[i];
    if (quote) {
      if (ch === "\\" && i + 1 < n) {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === ";") {
      const cur = topFrame();
      if (cur && cur.kind === "rule" && !cur.hasResetProp) {
        const decl = stripQuotedStringsForResetCheck(maskedCss.slice(segStart, i));
        if (TAILWIND_RESET_PROP_RE.test(decl)) cur.hasResetProp = true;
      }
      segStart = i + 1;
      continue;
    }
    if (ch === "{") {
      const rawHeader = maskedCss.slice(segStart, i);
      const headerTrim = rawHeader.trim();
      const leadingWs = rawHeader.length - rawHeader.trimStart().length;
      const headerOffset = segStart + leadingWs;
      const parent = topFrame();
      const parentInLayer = parent ? parent.inLayer : false;
      const parentInRule = parent ? parent.inRule : false;

      if (/^@layer(?:\s|$)/i.test(headerTrim)) {
        stack.push({
          kind: "layer",
          inLayer: true,
          inRule: parentInRule,
          parentInRule,
          isBareBase: false,
          hasResetProp: false,
          headerOffset,
        });
      } else if (headerTrim.startsWith("@")) {
        stack.push({
          kind: "at",
          inLayer: parentInLayer,
          inRule: parentInRule,
          parentInRule,
          isBareBase: false,
          hasResetProp: false,
          headerOffset,
        });
      } else {
        stack.push({
          kind: "rule",
          inLayer: parentInLayer,
          inRule: true,
          parentInRule,
          isBareBase: isBareBaseSelector(headerTrim),
          hasResetProp: false,
          headerOffset,
        });
      }
      segStart = i + 1;
      continue;
    }
    if (ch === "}") {
      const cur = topFrame();
      if (cur) {
        if (cur.kind === "rule" && !cur.hasResetProp) {
          const tail = stripQuotedStringsForResetCheck(maskedCss.slice(segStart, i));
          if (TAILWIND_RESET_PROP_RE.test(tail)) cur.hasResetProp = true;
        }
        const popped = stack.pop();
        if (
          popped &&
          popped.kind === "rule" &&
          !popped.inLayer &&
          !popped.parentInRule &&
          popped.isBareBase &&
          popped.hasResetProp
        ) {
          addHard(
            "unlayered-tailwind-v4-reset",
            popped.headerOffset,
            "Unlayered base/universal CSS rule in Tailwind v4 stylesheet overrides utility classes; wrap in @layer base { ... }."
          );
        }
      }
      segStart = i + 1;
      continue;
    }
  }
}

function extractTokensFromText(text, isCssContext, definedTokens) {
  if (isCssContext) {
    const cssDefRe = /(?<![-\w])(--[A-Za-z0-9_-]+)\s*:/g;
    for (const m of text.matchAll(cssDefRe)) {
      definedTokens.add(m[1]);
    }
  }
  const setPropRe = /setProperty\(\s*['"](--[A-Za-z0-9_-]+)['"]/g;
  for (const m of text.matchAll(setPropRe)) {
    definedTokens.add(m[1]);
  }
  const objKeyRe = /['"](--[A-Za-z0-9_-]+)['"]\s*:/g;
  for (const m of text.matchAll(objKeyRe)) {
    definedTokens.add(m[1]);
  }
}

function extractTokensFromFile(rel, rawContent, definedTokens) {
  const ext = path.extname(rel).toLowerCase();
  if (ext === ".css" || ext === ".scss") {
    const masked = maskCssComments(rawContent, ext === ".scss");
    extractTokensFromText(masked, true, definedTokens);
    return;
  }
  if (ext === ".html" || ext === ".htm" || ext === ".vue" || ext === ".svelte") {
    const { masked, styleBlocks } = maskMarkupAndExtractStyles(rawContent);
    for (const sb of styleBlocks) {
      extractTokensFromText(sb.text, true, definedTokens);
    }
    const inlineStyleRe = /(?<![-\w])style\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
    for (const m of masked.matchAll(inlineStyleRe)) {
      extractTokensFromText(m[1] ?? m[2] ?? "", true, definedTokens);
    }
    extractTokensFromText(masked, false, definedTokens);
    return;
  }
  const isJsx = ext === ".jsx" || ext === ".tsx";
  const masked = maskJsComments(rawContent, isJsx);
  extractTokensFromText(masked, false, definedTokens);
}

function gitBatchReadBlobs(repoRoot, shaToSize, definedTokens, relsBySha) {
  const uniqueShas = Array.from(shaToSize.keys()).filter((s) => BATCH_SHA_RE.test(s));
  if (uniqueShas.length === 0) return;

  let chunk = [];
  let chunkBytes = 0;

  const flushChunk = () => {
    if (chunk.length === 0) return;
    let out;
    try {
      out = execFileSync("git", ["cat-file", "--batch"], {
        cwd: repoRoot,
        input: Buffer.from(chunk.join("\n") + "\n", "utf8"),
        maxBuffer: MAX_BUFFER,
        encoding: "buffer",
        shell: false,
        stdio: ["pipe", "pipe", "pipe"],
      });
    } catch {
      chunk = [];
      chunkBytes = 0;
      return;
    }
    let pos = 0;
    while (pos < out.length) {
      const nl = out.indexOf(0x0a, pos);
      if (nl === -1) break;
      const header = out.subarray(pos, nl).toString("utf8");
      pos = nl + 1;
      const parts = header.split(" ");
      if (parts.length < 3) continue;
      const sha = parts[0];
      const size = Number(parts[2]);
      if (parts[1] !== "blob") {
        if (Number.isFinite(size) && size >= 0 && pos + size < out.length) {
          pos += size + 1;
        }
        continue;
      }
      if (!Number.isFinite(size) || size < 0 || pos + size >= out.length) break;
      const blobBuf = out.subarray(pos, pos + size);
      pos += size;
      if (out[pos] !== 0x0a) break;
      pos += 1;
      if (size > MAX_FILE_BYTES || isBinaryBuffer(blobBuf)) continue;
      const text = blobBuf.toString("utf8");
      const rels = relsBySha.get(sha) || [];
      for (const rel of rels) {
        extractTokensFromFile(rel, text, definedTokens);
      }
    }
    chunk = [];
    chunkBytes = 0;
  };

  for (const sha of uniqueShas) {
    const sz = shaToSize.get(sha);
    if (!Number.isFinite(sz) || sz < 0 || sz > MAX_FILE_BYTES) continue;
    const est = sz + 128;
    if (chunk.length > 0 && chunkBytes + est > BATCH_MAX_BYTES) {
      flushChunk();
    }
    chunk.push(sha);
    chunkBytes += est;
  }
  flushChunk();
}

function collectDefinedTokens(opts, repoRoot, isGitRepo, config, files, indexMap, treeMap) {
  const definedTokens = new Set();
  for (const f of files) {
    extractTokensFromFile(f.rel, f.content, definedTokens);
  }

  const scannedSet = new Set(files.map((f) => f.rel));
  if (opts.mode === "staged" || opts.mode === "diff") {
    const map = opts.mode === "staged" ? indexMap : treeMap;
    const shaToSize = new Map();
    const relsBySha = new Map();
    const needSizeSet = new Set();

    for (const [rel, meta] of map.entries()) {
      if (scannedSet.has(rel)) continue;
      if (shouldSkipPath(rel, config.ignorePaths, DEF_EXTS, true)) continue;
      if (meta.mode === "120000" || meta.mode === "160000") continue;
      if (opts.mode === "diff" && meta.type !== "blob") continue;
      if (!BATCH_SHA_RE.test(meta.sha)) continue;
      if (!relsBySha.has(meta.sha)) relsBySha.set(meta.sha, []);
      relsBySha.get(meta.sha).push(rel);
      if (opts.mode === "diff") {
        if (Number.isFinite(meta.size) && meta.size <= MAX_FILE_BYTES) {
          shaToSize.set(meta.sha, meta.size);
        }
      } else {
        needSizeSet.add(meta.sha);
      }
    }

    const needSizeShas = Array.from(needSizeSet);

    if (opts.mode === "staged" && needSizeShas.length > 0) {
      try {
        const checkOut = execFileSync("git", ["cat-file", "--batch-check"], {
          cwd: repoRoot,
          input: Buffer.from(needSizeShas.join("\n") + "\n", "utf8"),
          maxBuffer: MAX_BUFFER,
          encoding: "utf8",
          shell: false,
          stdio: ["pipe", "pipe", "pipe"],
        });
        for (const line of checkOut.split("\n")) {
          if (!line) continue;
          const parts = line.split(" ");
          if (parts.length < 3 || parts[1] !== "blob") continue;
          const sha = parts[0];
          const sz = Number(parts[2]);
          if (Number.isFinite(sz) && sz >= 0 && sz <= MAX_FILE_BYTES) {
            shaToSize.set(sha, sz);
          }
        }
      } catch {
        return definedTokens;
      }
    }

    gitBatchReadBlobs(repoRoot, shaToSize, definedTokens, relsBySha);
    return definedTokens;
  }

  // "default" or "full-tree": read DEF_EXTS files from disk silently
  const realRepo = fs.realpathSync(repoRoot);
  let defRels;
  if (isGitRepo) {
    const lsRaw = runGit(repoRoot, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
      encoding: "utf8",
    });
    const set = new Set();
    for (const rawPath of lsRaw.split("\0")) {
      if (!rawPath) continue;
      const rel = normalizeRelPath(rawPath);
      if (!scannedSet.has(rel) && !shouldSkipPath(rel, config.ignorePaths, DEF_EXTS, true)) {
        set.add(rel);
      }
    }
    defRels = Array.from(set).sort();
  } else {
    defRels = walkNonGitTree(realRepo, config.ignorePaths, DEF_EXTS, true).filter(
      (rel) => !scannedSet.has(rel)
    );
  }
  const silentWarnings = [];
  for (const rel of defRels) {
    const content = readContainedDiskFile(realRepo, rel, silentWarnings);
    if (content !== null) extractTokensFromFile(rel, content, definedTokens);
  }
  return definedTokens;
}

function scanUndefinedCssTokens(masked, definedTokens, rel, lineStarts, warnings) {
  const seen = new Set();
  const varRe = /(?<![-\w])var\s*\(/gi;
  for (const m of masked.matchAll(varRe)) {
    const afterOpen = m.index + m[0].length;
    const slice = masked.slice(afterOpen, Math.min(masked.length, afterOpen + 256));
    const tokMatch = /^\s*(--[A-Za-z0-9_-]+)\s*([,)])/.exec(slice);
    if (!tokMatch) continue;
    const tokenName = tokMatch[1];
    const sep = tokMatch[2];
    if (sep === ",") continue;
    if (tokenName.startsWith("--tw-")) continue;
    if (definedTokens.has(tokenName)) continue;
    const ln = lineNumberAt(lineStarts, m.index);
    const key = `${ln}:${tokenName}`;
    if (seen.has(key)) continue;
    seen.add(key);
    warnings.push({
      rule: "undefined-css-token",
      file: rel,
      line: ln,
      message: "CSS custom property reference has no matching repo definition or fallback; verify token spelling or add a fallback.",
    });
  }
}

function scanFile(rel, rawContent, { allowExternalFonts, hasDesignMd, definedTokens }, hardViolations, warnings) {
  const ext = path.extname(rel).toLowerCase();
  const isCss = ext === ".css" || ext === ".scss";
  const isMarkup = ext === ".html" || ext === ".htm" || ext === ".vue" || ext === ".svelte";
  const isJsxOrQml = ext === ".jsx" || ext === ".tsx" || ext === ".qml";

  let masked = rawContent;
  let styleBlocks = [];

  if (ext === ".css") {
    masked = maskCssComments(rawContent, false);
    styleBlocks = [{ text: masked, offset: 0 }];
  } else if (ext === ".scss") {
    masked = maskCssComments(rawContent, true);
    styleBlocks = [{ text: masked, offset: 0 }];
  } else if (isMarkup) {
    const res = maskMarkupAndExtractStyles(rawContent);
    masked = res.masked;
    styleBlocks = res.styleBlocks;
  } else if (isJsxOrQml) {
    masked = maskJsComments(rawContent, true);
  }

  const lineStarts = buildLineStarts(rawContent);
  const addHard = (rule, offset, message) => {
    hardViolations.push({ rule, file: rel, line: lineNumberAt(lineStarts, offset), message });
  };
  const addWarn = (rule, offset, message) => {
    warnings.push({ rule, file: rel, line: lineNumberAt(lineStarts, offset), message });
  };

  // --- Rule 1: transition-all ---
  for (const sb of styleBlocks) {
    const reCss = /(?<![-\w])transition(?:-property)?\s*:\s*all\b/gi;
    for (const m of sb.text.matchAll(reCss)) {
      addHard(
        "transition-all",
        sb.offset + m.index,
        "Avoid 'transition: all'; enumerate explicit properties (e.g., transform, opacity)."
      );
    }
  }

  if (isMarkup || ext === ".jsx" || ext === ".tsx") {
    const seenClassMatches = new Set();
    const recordClassSpan = (spanText, spanStart) => {
      const reTw = /(?<![-\w])transition-all(?![-\w])/g;
      for (const m of spanText.matchAll(reTw)) {
        const abs = spanStart + m.index;
        if (!seenClassMatches.has(abs)) {
          seenClassMatches.add(abs);
          addHard(
            "transition-all",
            abs,
            "Avoid 'transition-all'; use explicit utilities like transition-transform or transition-opacity."
          );
        }
      }
    };

    const classAttrRe = /(?<![-\w])(?:className|v-bind:class|:class|class)\s*=\s*/g;
    for (const m of masked.matchAll(classAttrRe)) {
      const valStart = m.index + m[0].length;
      const ch = masked[valStart];
      if (ch === '"' || ch === "'") {
        const end = masked.indexOf(ch, valStart + 1);
        const spanEnd = end === -1 ? Math.min(masked.length, valStart + 2048) : Math.min(end, valStart + 2048);
        recordClassSpan(masked.slice(valStart + 1, spanEnd), valStart + 1);
      } else if (ch === "{") {
        const close = scanBalancedBraces(masked, valStart, 2048);
        const spanEnd = close === -1 ? Math.min(masked.length, valStart + 2048) : close;
        recordClassSpan(masked.slice(valStart + 1, spanEnd), valStart + 1);
      }
    }

    const helperRe = /(?<![-\w])(?:clsx|cn|twMerge)\s*\(/g;
    for (const m of masked.matchAll(helperRe)) {
      const openIdx = m.index + m[0].length - 1;
      const close = scanBalancedParens(masked, openIdx, 2048);
      const spanEnd = close === -1 ? Math.min(masked.length, openIdx + 2048) : close;
      recordClassSpan(masked.slice(openIdx + 1, spanEnd), openIdx + 1);
    }
  }

  // --- Rule 2: viewport-zoom-lock ---
  if (isMarkup || ext === ".jsx" || ext === ".tsx") {
    const metaRe = /<meta\b/gi;
    for (const m of masked.matchAll(metaRe)) {
      const close = scanBalancedOpeningTag(masked, m.index, 2048);
      if (close === -1) continue;
      const tag = masked.slice(m.index, close + 1);
      if (!/(?<![-\w])name\s*=\s*["']viewport["']/i.test(tag)) continue;
      const contentMatch = /(?<![-\w])content\s*=\s*(?:"([^"]{0,512})"|'([^']{0,512})')/i.exec(tag);
      const contentVal = contentMatch ? (contentMatch[1] ?? contentMatch[2] ?? "") : "";
      if (
        /\buser-scalable\s*=\s*(?:no|0)\b/i.test(contentVal) ||
        /\bmaximum-scale\s*=\s*(?:0(?:\.\d+)?|1(?:\.0+)?)(?=$|[^\d.])/i.test(contentVal)
      ) {
        addHard(
          "viewport-zoom-lock",
          m.index,
          "Do not lock viewport zoom (user-scalable=no/0 or maximum-scale<=1 violates WCAG 1.4.4)."
        );
      }
    }
  }

  // --- Rule 3: paste-blocking ---
  if (!isCss) {
    // JSX / TSX / Svelte 5 onPaste={...} / onpaste={...}
    const jsxPasteRe = /\bon[Pp]aste\s*=\s*\{/g;
    for (const m of masked.matchAll(jsxPasteRe)) {
      const braceIdx = m.index + m[0].length - 1;
      const close = scanBalancedBraces(masked, braceIdx, 1024);
      const end = close === -1 ? Math.min(masked.length, braceIdx + 1024) : close;
      const body = masked.slice(braceIdx, end + 1);
      if (/\bpreventDefault\s*\(/.test(body)) {
        addHard(
          "paste-blocking",
          m.index,
          "Do not block paste via preventDefault() (breaks password managers and WCAG 2.2 3.3.8)."
        );
      }
    }

    // HTML inline quote-matched onpaste="..." / onpaste='...'
    for (const htmlPasteRe of [
      /\bonpaste\s*=\s*"[^"]{0,512}(?:preventDefault|\breturn\s+false\b)[^"]{0,512}"/gi,
      /\bonpaste\s*=\s*'[^']{0,512}(?:preventDefault|\breturn\s+false\b)[^']{0,512}'/gi,
    ]) {
      for (const m of masked.matchAll(htmlPasteRe)) {
        addHard(
          "paste-blocking",
          m.index,
          "Do not block paste in inline onpaste handlers (breaks password managers and WCAG 2.2 3.3.8)."
        );
      }
    }

    // Vue @paste.prevent / v-on:paste.stop.prevent
    const vuePasteRe = /(?:@|v-on:)paste(?:\.[a-z]+){0,6}\.prevent\b/gi;
    for (const m of masked.matchAll(vuePasteRe)) {
      addHard(
        "paste-blocking",
        m.index,
        "Do not block paste via Vue .prevent modifier (breaks password managers and WCAG 2.2 3.3.8)."
      );
    }

    // Svelte 4 on:paste|preventDefault
    const sveltePasteRe = /\bon:paste(?:\|[a-z]+){0,6}\|preventDefault\b/gi;
    for (const m of masked.matchAll(sveltePasteRe)) {
      addHard(
        "paste-blocking",
        m.index,
        "Do not block paste via Svelte |preventDefault modifier (breaks password managers and WCAG 2.2 3.3.8)."
      );
    }
  }

  // --- Rule 4: unsafe-html-sink ---
  if (!isCss) {
    const sinkRe =
      /\bdangerouslySetInnerHTML\b|\.innerHTML\s*\+?=(?!=)|\.outerHTML\s*\+?=(?!=)|\bdocument\.write(?:ln)?\s*\(|\.insertAdjacentHTML\s*\(/g;
    for (const m of masked.matchAll(sinkRe)) {
      addHard(
        "unsafe-html-sink",
        m.index,
        "Avoid raw HTML injection sinks; render text nodes or isolate DOMPurify in an allowlisted SafeHtml wrapper."
      );
    }
  }

  // --- Rule 5: tabnab-target-blank ---
  if (isMarkup || ext === ".jsx" || ext === ".tsx") {
    const anchorRe = /<a\b/gi;
    for (const m of masked.matchAll(anchorRe)) {
      const close = scanBalancedOpeningTag(masked, m.index, 2048);
      if (close === -1) continue;
      const tag = masked.slice(m.index, close + 1);
      if (!/(?<![-\w])target\s*=\s*["']_blank["']/i.test(tag)) continue;
      if (!/(?<![-\w])rel\s*=\s*["'][^"']{0,256}\bnoopener\b/i.test(tag)) {
        addHard(
          "tabnab-target-blank",
          m.index,
          'External <a target="_blank"> must include rel="noopener noreferrer".'
        );
      }
    }
  }

  // --- Rule 6: global-will-change ---
  for (const sb of styleBlocks) {
    scanCssRules(sb.text, sb.offset, ({ header, headerOffset, body }) => {
      if (!hasStandaloneUniversalSelector(header)) return;
      if (/(?<![-\w])will-change\s*:/i.test(body)) {
        addHard(
          "global-will-change",
          headerOffset,
          "Do not apply will-change on universal '*' selectors (exhausts GPU VRAM)."
        );
      }
    });
  }

  // --- Rule 7: hotlinked-external-font ---
  if (!allowExternalFonts) {
    const seenFontLines = new Set();
    const recordFont = (offset) => {
      const ln = lineNumberAt(lineStarts, offset);
      if (seenFontLines.has(ln)) return;
      seenFontLines.add(ln);
      addHard(
        "hotlinked-external-font",
        offset,
        "Avoid hotlinked Google Fonts (IP leak); self-host via @fontsource or opt in explicitly."
      );
    };

    if (isMarkup || ext === ".jsx" || ext === ".tsx") {
      const linkRe = /<link\b/gi;
      for (const m of masked.matchAll(linkRe)) {
        const close = scanBalancedOpeningTag(masked, m.index, 2048);
        if (close === -1) continue;
        const tag = masked.slice(m.index, close + 1);
        if (/fonts\.(?:googleapis|gstatic)\.com/i.test(tag)) {
          recordFont(m.index);
        }
      }
    }

    const importRe = /@import[^;\n]{0,512}/gi;
    for (const m of masked.matchAll(importRe)) {
      if (/fonts\.(?:googleapis|gstatic)\.com/i.test(m[0])) {
        recordFont(m.index);
      }
    }

    const urlRe = /url\([^)\n]{0,512}\)/gi;
    for (const m of masked.matchAll(urlRe)) {
      if (/fonts\.(?:googleapis|gstatic)\.com/i.test(m[0])) {
        recordFont(m.index);
      }
    }
  }

  // --- Warning 1: outline-none-check ---
  const outlineCheckedLines = new Set();
  for (const sb of styleBlocks) {
    scanCssRules(sb.text, sb.offset, ({ header, body, bodyOffset }) => {
      const outRe = /(?<![-\w])outline\s*:\s*(?:none|0)\b/gi;
      for (const m of body.matchAll(outRe)) {
        const abs = bodyOffset + m.index;
        const ln = lineNumberAt(lineStarts, abs);
        if (outlineCheckedLines.has(ln)) continue;
        outlineCheckedLines.add(ln);
        if (!/focus-visible|ring/i.test(header) && !/focus-visible|ring/i.test(body)) {
          addWarn(
            "outline-none-check",
            abs,
            "Verify removing outline preserves a visible :focus-visible replacement indicator."
          );
        }
      }
    });
  }
  const lines = masked.split("\n");
  for (let idx = 0; idx < lines.length; idx++) {
    const ln = idx + 1;
    const line = lines[idx];
    if (/(?<![-\w])outline-none(?![-\w])/i.test(line)) {
      if (!/focus-visible|ring/i.test(line)) {
        addWarn(
          "outline-none-check",
          lineStarts[idx],
          "Verify 'outline-none' pairs with a visible focus-visible ring replacement."
        );
      }
    } else if (!isCss && !outlineCheckedLines.has(ln) && /(?<![-\w])outline\s*:\s*(?:none|0)\b/i.test(line)) {
      if (!/focus-visible|ring/i.test(line)) {
        addWarn(
          "outline-none-check",
          lineStarts[idx],
          "Verify removing outline preserves a visible :focus-visible replacement indicator."
        );
      }
    }
  }

  // --- Warning 2: layout-prop-transition ---
  const layoutPropsRe =
    /(?<![-\w])(?:top|right|bottom|left|width|height|margin|padding|border-width|font-size)(?![-\w])/i;
  for (const sb of styleBlocks) {
    const trRe = /(?<![-\w])transition(?:-property)?\s*:([^;\n{}]{0,256})/gi;
    for (const m of sb.text.matchAll(trRe)) {
      if (layoutPropsRe.test(m[1])) {
        addWarn(
          "layout-prop-transition",
          sb.offset + m.index,
          "Transitioning layout properties triggers reflow; prefer compositor-only transform/opacity."
        );
      }
    }
  }

  // --- Warning 3: raw-100vh ---
  const vhRe = /(?<![-\w])(?:100vh|h-screen)(?![-\w])/g;
  for (const m of masked.matchAll(vhRe)) {
    addWarn(
      "raw-100vh",
      m.index,
      "Consider 100dvh/100svh instead of raw 100vh/h-screen to avoid mobile browser toolbar clipping."
    );
  }

  // --- Warning 4: hardcoded-pure-bw (when DESIGN.md exists) ---
  if (hasDesignMd) {
    const baseLower = path.basename(rel).toLowerCase();
    if (!baseLower.includes("token") && !baseLower.includes("theme")) {
      for (let idx = 0; idx < lines.length; idx++) {
        const line = lines[idx];
        const bwRe = /#(?:000000|ffffff)(?![0-9a-fA-F])/gi;
        for (const m of line.matchAll(bwRe)) {
          const before = line.slice(0, m.index);
          if (/--[A-Za-z0-9_-]+\s*:[^;{}]*$/.test(before)) continue;
          addWarn(
            "hardcoded-pure-bw",
            lineStarts[idx] + m.index,
            "Prefer semantic tokens from DESIGN.md over hardcoded pure #000000/#ffffff."
          );
        }
      }
    }
  }
  // --- Rule 8: unlayered-tailwind-v4-reset ---
  if (isCss) {
    checkUnlayeredTailwindResets(masked, addHard);
  }

  // --- Warning 5: undefined-css-token ---
  if (definedTokens && (isCss || isMarkup || ext === ".jsx" || ext === ".tsx")) {
    scanUndefinedCssTokens(masked, definedTokens, rel, lineStarts, warnings);
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (!fs.existsSync(opts.repo) || !fs.statSync(opts.repo).isDirectory()) {
    die("--repo path is not an existing directory: " + opts.repo, 2);
  }

  const gitTop = resolveGitToplevel(opts.repo);
  const isGitRepo = gitTop !== null;
  const repoRoot = isGitRepo ? gitTop : fs.realpathSync(opts.repo);

  const config = loadConfig(repoRoot);
  const allowExternalFonts = opts.allowExternalFonts || config.allowExternalFonts;
  const hasDesignMd = fs.existsSync(path.join(repoRoot, "DESIGN.md"));

  const hardViolations = [];
  const warnings = [];

  const { files, indexMap, treeMap } = collectFiles(opts, repoRoot, isGitRepo, config, warnings);
  const definedTokens =
    files.length > 0
      ? collectDefinedTokens(opts, repoRoot, isGitRepo, config, files, indexMap, treeMap)
      : new Set();

  for (const f of files) {
    scanFile(f.rel, f.content, { allowExternalFonts, hasDesignMd, definedTokens }, hardViolations, warnings);
  }

  const ok = hardViolations.length === 0;
  if (opts.json) {
    writeOut(
      JSON.stringify({
        scannedFiles: files.length,
        hardViolations,
        warnings,
        ok,
      }) + "\n"
    );
    process.exit(ok ? 0 : 1);
  }

  for (const f of hardViolations) {
    writeOut(`FAIL  [${f.rule}] ${f.file}:${f.line} — ${f.message}\n`);
  }
  for (const w of warnings) {
    writeOut(`WARN  [${w.rule}] ${w.file}:${w.line} — ${w.message}\n`);
  }
  writeOut(
    `ui-slop-check: ${files.length} files scanned, ${hardViolations.length} hard violation(s), ${warnings.length} warning(s)\n`
  );
  process.exit(ok ? 0 : 1);
}

main();
