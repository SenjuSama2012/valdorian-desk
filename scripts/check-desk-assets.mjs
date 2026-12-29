#!/usr/bin/env node
/**
 * Fail-closed static asset integrity & hygiene gate for Valdorian Desk (Wave 6A).
 * Checks:
 *  - No symlinks on parent roots (`public/`, `src/assets/`), intermediate dirs, or leaf files.
 *  - Strict `.webp` extension allowlist under `public/assets/` and `src/assets/themes/`.
 *  - Rejects dangerous manifest keys/paths (`__proto__`, `constructor`, `prototype`, `..`, `\`, `%`, NUL).
 *  - Exact WebP RIFF size parity, chunk bounds + odd-byte padding, VP8/VP8L/VP8X dimensions (`<= 2048×2048`).
 *  - `sliceInsetPx` bounds (`0 < inset < min(w,h)/2`).
 *  - Zero orphaned files and zero missing manifest references across `public/assets/` and `src/assets/themes/`.
 *  - Combined visual asset budget `<= 12 MiB` (`12_582_912` bytes, excluding `.woff2` fonts).
 *  - Scans all CSS files under `src/` and `manifest.json` for external `http(s)://`, protocol-relative `//`, and unsafe `data:` URLs.
 *  - Rejects `<script>`, `on*`, `<foreignObject>`, `javascript:`, `<animate>`, external `<use href>`, and `<feTurbulence>` in SVGs.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const MANIFEST_PATH = path.join(ROOT, "src/assets/manifest.json");
const PUBLIC_ROOT = path.join(ROOT, "public");
const PUBLIC_ASSETS = path.join(PUBLIC_ROOT, "assets");
const SRC_ASSETS = path.join(ROOT, "src/assets");
const SRC_THEMES = path.join(SRC_ASSETS, "themes");
const MAX_TOTAL_BYTES = 12 * 1024 * 1024;
const MAX_DIM = 2048;

const errors = [];
const fail = (msg) => errors.push(msg);

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isSafeKeyOrPath(str) {
  if (typeof str !== "string" || str.length === 0) return false;
  if (FORBIDDEN_KEYS.has(str)) return false;
  if (str.includes("..") || str.includes("\\") || str.includes("%") || str.includes("\0")) return false;
  if (str.startsWith("/") || /^[a-zA-Z]:/.test(str)) return false;
  if (/[\x00-\x1f\x7f]/.test(str)) return false;
  return true;
}

function assertNotSymlink(targetPath) {
  if (!fs.existsSync(targetPath)) return false;
  const st = fs.lstatSync(targetPath);
  if (st.isSymbolicLink()) {
    fail(`Symlink forbidden: ${path.relative(ROOT, targetPath)}`);
    return false;
  }
  return true;
}

function walkFiles(dir, allowedExts, collected = []) {
  if (!assertNotSymlink(dir)) return collected;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const st = fs.lstatSync(full);
    if (st.isSymbolicLink()) {
      fail(`Symlink forbidden: ${path.relative(ROOT, full)}`);
      continue;
    }
    if (st.isDirectory()) {
      walkFiles(full, allowedExts, collected);
    } else if (st.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (allowedExts && !allowedExts.has(ext)) {
        fail(`Disallowed file type in asset directory: ${path.relative(ROOT, full)}`);
      }
      collected.push(full);
    }
  }
  return collected;
}

function parseWebpDimensions(buf, relPath) {
  if (buf.length < 16) {
    fail(`WebP too short: ${relPath}`);
    return null;
  }
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WEBP") {
    fail(`Invalid WebP RIFF/WEBP signature: ${relPath}`);
    return null;
  }
  const riffSize = buf.readUInt32LE(4);
  if (riffSize !== buf.length - 8) {
    fail(`WebP RIFF size mismatch (polyglot/truncated): ${relPath} (header=${riffSize}, actual=${buf.length - 8})`);
    return null;
  }

  let offset = 12;
  while (offset + 8 <= buf.length) {
    const fourcc = buf.toString("ascii", offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + chunkSize;
    if (dataEnd > buf.length) {
      fail(`WebP truncated sub-chunk ${fourcc}: ${relPath}`);
      return null;
    }
    if (fourcc === "VP8X") {
      if (chunkSize < 10) {
        fail(`WebP VP8X chunk too short: ${relPath}`);
        return null;
      }
      const w = 1 + (buf[dataStart + 4] | (buf[dataStart + 5] << 8) | (buf[dataStart + 6] << 16));
      const h = 1 + (buf[dataStart + 7] | (buf[dataStart + 8] << 8) | (buf[dataStart + 9] << 16));
      return { width: w, height: h };
    }
    if (fourcc === "VP8L") {
      if (chunkSize < 5 || buf[dataStart] !== 0x2f) {
        fail(`Invalid WebP VP8L header: ${relPath}`);
        return null;
      }
      const bits = buf.readUInt32LE(dataStart + 1);
      const w = (bits & 0x3fff) + 1;
      const h = ((bits >> 14) & 0x3fff) + 1;
      return { width: w, height: h };
    }
    if (fourcc === "VP8 ") {
      if (
        chunkSize < 10 ||
        buf[dataStart + 3] !== 0x9d ||
        buf[dataStart + 4] !== 0x01 ||
        buf[dataStart + 5] !== 0x2a
      ) {
        fail(`Invalid WebP VP8 start code: ${relPath}`);
        return null;
      }
      const w = buf.readUInt16LE(dataStart + 6) & 0x3fff;
      const h = buf.readUInt16LE(dataStart + 8) & 0x3fff;
      return { width: w, height: h };
    }
    offset = dataEnd + (chunkSize % 2);
  }
  fail(`WebP missing VP8/VP8L/VP8X image header: ${relPath}`);
  return null;
}

// 1. Check parent roots for symlinks
assertNotSymlink(PUBLIC_ROOT);
assertNotSymlink(PUBLIC_ASSETS);
assertNotSymlink(SRC_ASSETS);
assertNotSymlink(SRC_THEMES);

// 2. Load & validate manifest
if (!fs.existsSync(MANIFEST_PATH)) {
  fail("Missing src/assets/manifest.json");
} else {
  const raw = fs.readFileSync(MANIFEST_PATH, "utf8");
  if (/https?:\/\//i.test(raw) || /["']\/\//.test(raw)) {
    fail("External URL forbidden inside src/assets/manifest.json");
  }
  let manifest;
  try {
    manifest = JSON.parse(raw);
  } catch (err) {
    fail(`Invalid JSON in src/assets/manifest.json: ${err.message}`);
  }
  if (manifest) {
    if (manifest.schemaVersion !== 1) fail("manifest.schemaVersion must be 1");
    if (manifest.maxTotalAssetBytes !== MAX_TOTAL_BYTES) {
      fail(`manifest.maxTotalAssetBytes must equal ${MAX_TOTAL_BYTES}`);
    }

    const seenPublic = new Set();
    const seenBackdrops = new Set();
    let totalBytes = 0;

    const checkSection = (sectionName, baseDir, seenSet, requireSlice) => {
      const section = manifest[sectionName];
      if (!section || typeof section !== "object" || Array.isArray(section)) {
        fail(`Missing or invalid manifest section: ${sectionName}`);
        return;
      }
      for (const key of Object.keys(section)) {
        if (!isSafeKeyOrPath(key)) {
          fail(`Unsafe manifest key in ${sectionName}: ${key}`);
          continue;
        }
        const entry = section[key];
        if (!entry || typeof entry !== "object") {
          fail(`Invalid entry ${sectionName}.${key}`);
          continue;
        }
        if (!isSafeKeyOrPath(entry.path) || !entry.path.endsWith(".webp")) {
          fail(`Unsafe or non-.webp path in ${sectionName}.${key}: ${entry.path}`);
          continue;
        }
        const full = path.join(baseDir, entry.path);
        const rel = path.relative(ROOT, full);
        if (!fs.existsSync(full)) {
          fail(`Missing asset file referenced by ${sectionName}.${key}: ${rel}`);
          continue;
        }
        if (!assertNotSymlink(full)) continue;
        const buf = fs.readFileSync(full);
        if (buf.length !== entry.bytes) {
          fail(`Byte mismatch for ${rel}: manifest=${entry.bytes}, actual=${buf.length}`);
        }
        const dims = parseWebpDimensions(buf, rel);
        if (dims) {
          if (dims.width > MAX_DIM || dims.height > MAX_DIM) {
            fail(`WebP exceeds ${MAX_DIM}px cap: ${rel} (${dims.width}x${dims.height})`);
          }
          if (dims.width !== entry.width || dims.height !== entry.height) {
            fail(`Dimension mismatch for ${rel}: manifest=${entry.width}x${entry.height}, actual=${dims.width}x${dims.height}`);
          }
          if (requireSlice) {
            const minSide = Math.min(dims.width, dims.height);
            if (
              typeof entry.sliceInsetPx !== "number" ||
              !Number.isInteger(entry.sliceInsetPx) ||
              entry.sliceInsetPx <= 0 ||
              entry.sliceInsetPx >= minSide / 2
            ) {
              fail(`Invalid sliceInsetPx for ${rel}: ${entry.sliceInsetPx}`);
            }
          }
        }
        seenSet.add(path.resolve(full));
        totalBytes += buf.length;
      }
    };

    checkSection("frames", PUBLIC_ASSETS, seenPublic, true);
    checkSection("surfaces", PUBLIC_ASSETS, seenPublic, false);
    checkSection("patina", PUBLIC_ASSETS, seenPublic, false);
    checkSection("crests", PUBLIC_ASSETS, seenPublic, false);
    checkSection("props", PUBLIC_ASSETS, seenPublic, false);
    checkSection("backdrops", SRC_THEMES, seenBackdrops, false);

    // Check orphans across both directories
    const publicFiles = fs.existsSync(PUBLIC_ASSETS) ? walkFiles(PUBLIC_ASSETS, new Set([".webp"])) : [];
    for (const f of publicFiles) {
      if (!seenPublic.has(path.resolve(f))) {
        fail(`Orphaned file not in manifest.json: ${path.relative(ROOT, f)}`);
      }
    }
    const themeFiles = fs.existsSync(SRC_THEMES) ? walkFiles(SRC_THEMES, new Set([".webp"])) : [];
    for (const f of themeFiles) {
      if (!seenBackdrops.has(path.resolve(f))) {
        fail(`Orphaned backdrop not in manifest.json: ${path.relative(ROOT, f)}`);
      }
    }

    if (totalBytes > MAX_TOTAL_BYTES) {
      fail(`Visual asset budget exceeded: ${(totalBytes / 1048576).toFixed(2)} MiB > 12.00 MiB`);
    } else {
      console.log(
        `Assets checked: ${seenPublic.size} public/assets + ${seenBackdrops.size} backdrops = ${(totalBytes / 1048576).toFixed(2)} MiB / 12.00 MiB`,
      );
    }
  }
}

// 3. Scan ALL src/**/*.css for external URLs or unsafe data: URLs
const cssFiles = walkFiles(path.join(ROOT, "src"), null).filter((f) => f.endsWith(".css"));
for (const file of cssFiles) {
  const rel = path.relative(ROOT, file);
  const text = fs.readFileSync(file, "utf8");
  for (const match of text.matchAll(/(?:@import\s+["']([^"']+)["']|url\(\s*["']?([^"')]+)["']?\s*\))/gi)) {
    const ref = (match[1] ?? match[2] ?? "").trim();
    if (/^https?:\/\//i.test(ref) || ref.startsWith("//")) {
      fail(`External CSS URL forbidden in ${rel}: ${ref}`);
    }
    if (/^data:/i.test(ref) && !/^data:image\/(?:png|webp|jpeg);base64,/i.test(ref)) {
      fail(`Unsafe data: URI in ${rel}: ${ref.slice(0, 48)}`);
    }
  }
}

// 4. Scan any SVG under src/ or public/ for banned primitives
const svgRoots = [path.join(ROOT, "src"), PUBLIC_ROOT].filter((d) => fs.existsSync(d));
for (const dir of svgRoots) {
  const svgs = walkFiles(dir, null).filter((f) => f.endsWith(".svg"));
  for (const file of svgs) {
    const rel = path.relative(ROOT, file);
    const text = fs.readFileSync(file, "utf8");
    if (/<script\b/i.test(text)) fail(`SVG <script> forbidden: ${rel}`);
    if (/\bon[a-z]+\s*=/i.test(text)) fail(`SVG inline event handler forbidden: ${rel}`);
    if (/<foreignObject\b/i.test(text)) fail(`SVG <foreignObject> forbidden: ${rel}`);
    if (/<feTurbulence\b/i.test(text)) fail(`SVG <feTurbulence> forbidden: ${rel}`);
    if (/<animate\b/i.test(text)) fail(`SVG <animate> forbidden: ${rel}`);
    if (/javascript:/i.test(text)) fail(`SVG javascript: URI forbidden: ${rel}`);
    if (/<use[^>]+(?:href|xlink:href)\s*=\s*["'](?:https?:)?\/\//i.test(text)) {
      fail(`External SVG <use href> forbidden: ${rel}`);
    }
  }
}

if (errors.length > 0) {
  console.error(`Asset check failed with ${errors.length} error(s):`);
  for (const e of errors) console.error("  -", e);
  process.exit(1);
}
console.log("check-desk-assets: PASS (0 errors)");
