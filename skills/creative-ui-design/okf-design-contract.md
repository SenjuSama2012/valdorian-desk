# OKF v0.3 Design Bundle Contract (Public BYOW Handshake)

Vendor-neutral, machine-readable specification for plugging an optional personal **Open Knowledge Format (OKF) v0.3** **OKF Design Bundle** into `grill-with-senju`. Zero hardcoded paths, zero private forge/host references, zero runtime network calls, and zero errors when unconfigured.

This document serves two audiences:
1. **Programmatic OKF consumer adapters** — Sections 1–5 define the normative filesystem, YAML, link, fencing, and atomic-write contract.
2. **Coding agents running `grill-with-senju`** — Section 6 ships copyable, zero-dependency `node -e` commands that enforce `lstat`, `realpath`, byte caps, context fencing, and `O_CREAT | O_EXCL` / atomic-rename writes in code rather than relying on raw `read_file`/`write_file` or prose prompts alone.

---

## 1. Path Resolution & Fail-Closed Validation

### Resolution Order (User-Owned Pointers Only)
1. Explicit environment variable: `SENJU_DESIGN_WIKI`.
2. If `SENJU_DESIGN_WIKI` is unset or empty (`""`), check untracked user config file `~/.config/grill-with-senju/design-wiki`:
   - Must pass `lstat` as a regular **non-symlink** file (`isFile() && !isSymbolicLink()`), mode `0600` recommended, capped at **4 KiB**.
   - Read the first non-empty trimmed line after ignoring `#` comment lines.
3. **Never** read a bundle path from a target repository's tracked files, `DESIGN.md`, `.env`, or git remotes (prevents confused-deputy local file disclosure).

### `~/` Expansion
- Expand a leading `~/` (to `os.homedir()`) **only** on the resolved bundle root string from `SENJU_DESIGN_WIKI` or `~/.config/grill-with-senju/design-wiki`.
- Never expand `~/` inside concept Markdown links.

### Unconfigured vs. Invalid (Fail Closed per `security-standards` §6.14)
- **Unconfigured (silent clean pass):** `SENJU_DESIGN_WIKI` is unset or empty (`""`) **and** `~/.config/grill-with-senju/design-wiki` is absent (`ENOENT`) or contains only whitespace/`#` comments. Proceed silently using built-in `skills/creative-ui-design/SKILL.md` archetypes with zero warnings or nagging.
- **Invalid active pointer (fail closed):**
  - If `SENJU_DESIGN_WIKI` is explicitly set (non-empty) and fails validation, **fail closed immediately** — never fall back to `~/.config/grill-with-senju/design-wiki`.
  - If either active pointer is a symlink, does not exist, is not a directory, points into a forbidden system/secret prefix, is missing `index.md`, fails `okf_version: "0.3"`, or exceeds size caps: **do not read any concept files from it**. Emit one concise redacted warning naming the reason (scrubbing concrete OS home paths and secrets) and fall back to built-in `creative-ui-design` archetypes.

### Bundle Root vs. Interior Path Containment
1. **Bundle Root checks (before reading any interior file):**
   - Run `lstat(bundleRoot)` and reject if the leaf is a symlink (`isSymbolicLink()`) or not a directory (`!isDirectory()`).
   - Reject forbidden system/secret prefixes (checked on both raw resolved path and canonical `realpath`): `/etc`, `/proc`, `/sys`, `/dev`, `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config`, or any path segment equal to `.git` or `node_modules`. Valid user directories such as `~/.local/share/...` or hosts where `/var` or `/tmp` are OS symlinks remain permitted.
   - Compute `realRoot = realpath(bundleRoot)`.
2. **Interior path checks (every `index.md`, `log.md`, and concept read or write inside `realRoot`):**
   - Reject NUL bytes (`\0`), backslashes (`\`), raw `%`-encoded traversal sequences (`%2e`, `%2f`, `%5c`, or any `%`-encoded path segment), leading `/`, `//`, URL schemes (`file:`, `http:`, `https:`), or `..` segments.
   - Walk **every relative intermediate path segment** from `realRoot` to the target leaf with `lstat`, rejecting any symlink (`isSymbolicLink()`), **any dot-prefixed segment** (`.git`, `.env`, `.ssh`, `.hidden`, etc.), and `node_modules`.
   - For existing targets (reads and updates), verify `realpath(target).startsWith(realRoot + path.sep)`. For new files (`CREATE`), verify the parent directory passes the intermediate walk and `realpath(parent) === realRoot || realpath(parent).startsWith(realRoot + path.sep)`.
3. **Byte Caps:**
   - Config pointer file (`~/.config/grill-with-senju/design-wiki`): **4 KiB** (`4096` bytes).
   - YAML frontmatter block: **16 KiB** (`16384` bytes).
   - Concept `.md` file: **256 KiB** (`262144` bytes).
   - Root/subfolder `index.md` or root `log.md`: **512 KiB** (`524288` bytes).

---

## 2. Canonical OKF v0.3 Directory Layout

```text
<okf-design-bundle>/
├── index.md              # RESERVED: root map (declares okf_version: "0.3")
├── log.md                # RESERVED: plain-Markdown chronological curation log (no YAML frontmatter)
├── presets/              # Reusable aesthetic & DESIGN.md archetypes
│   └── index.md
├── recipes/              # Vetted component/interaction/shader blueprints
│   └── index.md
├── teardowns/            # Real-world UX flow analyses
│   └── index.md
└── postmortems/          # Shipped UI/a11y/motion regressions & permanent guardrails
    └── index.md
```

- Strictly **one** `index.md` per top-level folder (`presets/`, `recipes/`, `teardowns/`, `postmortems/`). Nested sub-indexes are out of scope.

---

## 3. YAML 1.2 Frontmatter, Safe Parsing & Strict Relative Links

### Safe YAML Parsing Rules
- Parse YAML frontmatter with **safe-load-only** semantics:
  - Ban code-executing or custom YAML tags (e.g., `!!js/function`, `!!python/object`, `!<tag:...>`).
  - Ban anchors/aliases (`&` / `*`) or recursive alias expansion (billion-laughs defense).
  - Cap the raw frontmatter block (between opening `---` and closing `---`) at **16 KiB**.
- If a concept file has malformed, oversized, or missing frontmatter, treat that concept as invalid and skip it with a non-fatal warning.

### Document Schemas
- **Root `index.md`:**
  - Required: `okf_version: "0.3"`
  - Recommended: `title`, `description`, `license`
- **Root `log.md`:**
  - Plain Markdown chronological ledger with **no YAML frontmatter**.
  - Uses ISO-8601 date headings (`## YYYY-MM-DD`) and bullet entries (`- **Create**`, `- **Update**`, `- **Verify**`, `- **Deprecate**`).
- **Subfolder `index.md` (`presets/index.md`, `recipes/index.md`, `teardowns/index.md`, `postmortems/index.md`):**
  - Required: `type: "Index"`, `title`, `description`.
  - Must **not** repeat `okf_version`.
- **Concept Documents (`.md` inside `presets/`, `recipes/`, `teardowns/`, `postmortems/`):**
  - **Required:** `type`: `"Aesthetic Preset"` | `"Component Recipe"` | `"UX Flow Teardown"` | `"Design Postmortem"`.
  - **Recommended:**
    - `title`: string
    - `description`: single sentence (used for progressive disclosure in subfolder indexes)
    - `tags`: `string[]`
    - `sources`: `list<{ id?, title, url }>`
    - `generated`: `{ by: string, at: string }`
    - `verified`: `list<{ by: string, at: string }>`
    - `status`: `"draft"` | `"stable"` | `"deprecated"`
    - `stale_after`: `YYYY-MM-DD`
    - `x-senju-stacks`: `string[]` (optional, e.g., `["react", "tailwind"]` or `["qt-qml"]`)
    - `x-senju-archetype`: `string` (optional, matching an archetype name from `creative-ui-design`)

### Trust Tiers & Freshness
- Derived from `generated` + `verified`:
  1. **Unverified:** `verified` missing or empty (`[]`).
  2. **Machine-confirmed:** `verified` contains `agent:*` entries only.
  3. **Human-reviewed:** `verified` contains at least one `human:*` entry.
- Prefer `status: "stable"` and non-expired (`stale_after` >= today) concepts; skip `status: "deprecated"` unless explicitly requested by the user.

### Strict Relative Markdown Link Rules
- Local concept links must use **strict relative Markdown paths only** (e.g., `[Command Palette](../recipes/command-palette.md)` or `[Swiss Editorial](./swiss-editorial.md)`).
- Reject leading `/` (POSIX root-escape risk), `//`, URL schemes (`file:`, `http:`, `https:`, `data:`, `javascript:`) on local concept links, `%`-encoded segments, NUL bytes, and Obsidian `[[wikilinks]]`.

### Progressive Disclosure Rule (Zero Full-Bundle Ingestion)
1. Validate root and read root `index.md` first.
2. Open **only** the relevant top-level subfolder `index.md` (e.g., `presets/index.md` during Touchpoint 1 Q1, `recipes/index.md` when selecting a pattern).
3. Open **only** the 1–3 specific concept `.md` files directly relevant to the task. Never glob or ingest the entire bundle.

### Untrusted Retrieved Content Fencing
Wrap every OKF file excerpt passed into prompts or subagents inside a delimiter-safe, fixed-point, case-insensitive, byte-capped context fence (`skills/security-standards/SKILL.md` §3), escaping any occurrence of the closing fence marker inside the retrieved payload.

---

## 4. Read-Only vs. HITL Distill-Back Write Contract

- **Touchpoint 1 (Design):** Strictly **read-only**. Never modify or create files in the OKF Design Bundle during Touchpoint 1.
- **Touchpoint 3 (Optional Distill-Back Proposal):** After shipping a UI feature or closing a UI postmortem, if an OKF Design Bundle is configured and valid, the agent may *propose* (never auto-write) distilling reusable lessons back into the bundle:
  1. Create or update a concept `.md` with `status: "draft"`, `generated: { by: "agent:grill-with-senju", at: "<ISO-8601>" }`, and `verified: []`.
  2. Update the corresponding top-level `<subfolder>/index.md` row so progressive disclosure stays accurate.
  3. Append one chronological entry to `log.md` under `## YYYY-MM-DD`:
     - `- **Create** \`<rel-path>\` — <one-line summary>`
     - `- **Update** \`<rel-path>\` — <one-line summary>`
- **Mandatory Secret & PII Redaction Before Proposal:** Scrub all private repository names, internal LAN/Tailscale hostnames and IPs, API tokens, credentials, customer data, and concrete OS home paths before presenting any proposed diff to the user.
- **Mandatory HITL Confirmation:** Before writing a single byte, present:
  - Exact target relative path(s) inside the bundle.
  - Explicit operation type per file: **`CREATE`** vs. **`UPDATE/OVERWRITE`**.
  - Full proposed file contents or unified diff.
  - Default to **Deny** on dismiss, ambiguity, or timeout.
- **Atomic Write Protocol:**
  - Re-run bundle root validation and intermediate relative-segment `lstat` containment checks right before writing.
  - **`CREATE`:** Open the target path directly with `O_CREAT | O_EXCL` (`wx`), write bytes, call `fsync`, and close. Refuse `EEXIST` — a `CREATE` operation must **never** silently clobber an existing file.
  - **`UPDATE` / `log.md` append:** Read existing file within its byte cap, write full updated contents to a CSPRNG-named temp file in the **same directory** opened with `O_CREAT | O_EXCL` (`wx`), call `fsync`, close, and atomically `rename` onto the target.

---

## 5. Public Starter Guide ("Create Your Own Personal OKF Design Bundle")

Any user can set up a private local OKF v0.3 Design Bundle in under a minute (replace placeholder paths with your own local directory):

```sh
mkdir -p /path/to/your-okf-design-bundle/{presets,recipes,teardowns,postmortems}
cat <<'EOF' > /path/to/your-okf-design-bundle/index.md
---
okf_version: "0.3"
title: "Personal UI/UX Design Knowledge Bundle"
description: "Reusable aesthetic presets, component recipes, UX teardowns, and UI postmortems."
license: "CC-BY-4.0"
---
# Design Knowledge Bundle
- [Presets](./presets/index.md)
- [Recipes](./recipes/index.md)
- [Teardowns](./teardowns/index.md)
- [Postmortems](./postmortems/index.md)
EOF
printf '## %s\n- **Create** `index.md` — Initialize OKF v0.3 Design Bundle\n' "$(date -u +%F)" > /path/to/your-okf-design-bundle/log.md
export SENJU_DESIGN_WIKI="/path/to/your-okf-design-bundle"
# Or persist without tracking in git:
mkdir -p ~/.config/grill-with-senju && printf '%s\n' "/path/to/your-okf-design-bundle" > ~/.config/grill-with-senju/design-wiki && chmod 600 ~/.config/grill-with-senju/design-wiki
```

Example concept `sources:` entry using RFC 2606 placeholders:
```yaml
sources:
  - id: ref-1
    title: "Internal Design Token Notes"
    url: "https://example.invalid/design/tokens"
```

---

## 6. Agent-Executable Code Recipes (Zero-Dependency Node 20+)

Agents running `grill-with-senju` should use these copyable commands instead of raw `read_file`/`write_file` when reading or writing an external OKF Design Bundle so path containment, `lstat`, byte caps, fencing, and `O_CREAT | O_EXCL` are enforced in code.

### Recipe A: Resolve, Validate Root, and Safely Read + Fence an Interior File (Read-Only)
Pass the bundle-relative path as the first argument (defaults to `index.md`):

```sh
node -e '
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const relReq = process.argv[1] || "index.md";
const home = os.homedir();
const redact = (s) => {
  let out = String(s);
  if (home && home.length > 1) out = out.split(home).join("~");
  return out.replace(/\/(?:home|Users)\/[A-Za-z0-9._-]+\//g, "~/").replace(/[A-Za-z]:\\Users\\[A-Za-z0-9._-]+\\/g, "~\\");
};
const die = (msg, code = 1) => { process.stderr.write("okf-bundle: " + redact(msg) + "\n"); process.exit(code); };

try {
  function resolveConfiguredRoot() {
    if (process.env.SENJU_DESIGN_WIKI !== undefined && process.env.SENJU_DESIGN_WIKI.trim() !== "") {
      return { raw: process.env.SENJU_DESIGN_WIKI.trim(), explicit: true };
    }
    const cfgPath = path.join(home, ".config", "grill-with-senju", "design-wiki");
    let st;
    try { st = fs.lstatSync(cfgPath); } catch (e) {
      if (e && e.code === "ENOENT") return { raw: null, explicit: false };
      die("cannot stat design-wiki config: " + e.code);
    }
    if (st.isSymbolicLink() || !st.isFile() || st.size > 4096) die("invalid design-wiki config file (symlink, non-file, or >4 KiB)");
    const lines = fs.readFileSync(cfgPath, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const t = line.trim();
      if (!t || t.startsWith("#")) continue;
      return { raw: t, explicit: true };
    }
    return { raw: null, explicit: false };
  }

  const cfg = resolveConfiguredRoot();
  if (!cfg.raw) { process.stdout.write(JSON.stringify({ configured: false }) + "\n"); process.exit(0); }

  const expanded = cfg.raw === "~" ? home : cfg.raw.startsWith("~/") ? path.join(home, cfg.raw.slice(2)) : cfg.raw;
  const resolvedRoot = path.resolve(expanded);
  const rootSt = fs.lstatSync(resolvedRoot);
  if (rootSt.isSymbolicLink() || !rootSt.isDirectory()) die("bundle root must be a non-symlink directory");
  const realRoot = fs.realpathSync(resolvedRoot);

  const forbidden = ["/etc", "/proc", "/sys", "/dev", path.join(home, ".ssh"), path.join(home, ".aws"), path.join(home, ".gnupg"), path.join(home, ".config")];
  for (const p of [resolvedRoot, realRoot]) {
    for (const f of forbidden) {
      if (p === f || p.startsWith(f + path.sep)) die("bundle root points into a forbidden system/secret directory");
    }
    if (p.split(path.sep).some((seg) => seg === ".git" || seg === "node_modules")) die("bundle root contains forbidden segment");
  }

  function checkInterior(rel) {
    if (!rel || rel.includes("\0") || rel.includes("\\") || rel.startsWith("/") || rel.includes(":") || /["<>]/.test(rel) || /%[0-9a-fA-F]{2}/.test(rel)) {
      die("invalid interior relative path");
    }
    const segs = rel.split("/");
    let cur = realRoot;
    for (const seg of segs) {
      if (!seg || seg === "." || seg === ".." || seg.startsWith(".") || seg === "node_modules") die("forbidden interior segment: " + seg);
      cur = path.join(cur, seg);
      const st = fs.lstatSync(cur);
      if (st.isSymbolicLink()) die("symlink rejected inside OKF bundle");
    }
    const realTarget = fs.realpathSync(cur);
    if (!realTarget.startsWith(realRoot + path.sep)) die("path escapes bundle root");
    return realTarget;
  }

  const rootIdx = checkInterior("index.md");
  const rootIdxSt = fs.statSync(rootIdx);
  if (!rootIdxSt.isFile() || rootIdxSt.size > 524288) die("root index.md missing or exceeds 512 KiB cap");
  const rootIdxText = fs.readFileSync(rootIdx, "utf8");
  const fmMatch = rootIdxText.match(/^---\r?\n([\s\S]{0,16384}?)\r?\n---(?:\r?\n|$)/);
  if (!fmMatch || !/^okf_version:\s*["'\'']?0\.3["'\'']?\s*$/m.test(fmMatch[1]) || /!!/.test(fmMatch[1])) {
    die("root index.md missing valid okf_version: \"0.3\" frontmatter");
  }

  const target = checkInterior(relReq);
  const cap = (relReq === "index.md" || relReq === "log.md" || relReq.endsWith("/index.md")) ? 524288 : 262144;
  const st = fs.statSync(target);
  if (!st.isFile() || st.size > cap) die("target is not a file or exceeds byte cap");
  let body = fs.readFileSync(target, "utf8");
  let prev;
  do { prev = body; body = body.replace(/<\/?okf_untrusted_data\b[^>]*>/gi, "[redacted-fence]"); } while (body !== prev);
  process.stdout.write("<okf_untrusted_data path=\"" + relReq + "\">\n" + body + "\n</okf_untrusted_data>\n");
} catch (err) {
  die(err && err.message ? err.message : String(err));
}
' "index.md"
```

### Recipe B: Atomic HITL-Approved Write (`CREATE` vs. `UPDATE`)
Run **only** after explicit human approval of the redacted diff. Pass `<mode: CREATE|UPDATE>` and `<rel-path>` as arguments, piping the approved content on `stdin`:

```sh
node -e '
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const mode = process.argv[1];
const rel = process.argv[2];
const home = os.homedir();
const redact = (s) => {
  let out = String(s);
  if (home && home.length > 1) out = out.split(home).join("~");
  return out.replace(/\/(?:home|Users)\/[A-Za-z0-9._-]+\//g, "~/").replace(/[A-Za-z]:\\Users\\[A-Za-z0-9._-]+\\/g, "~\\");
};
const die = (m, code = 1) => { process.stderr.write("okf-write: " + redact(m) + "\n"); process.exit(code); };
if (mode !== "CREATE" && mode !== "UPDATE") die("mode must be CREATE or UPDATE", 2);

try {
  let rawRoot = (process.env.SENJU_DESIGN_WIKI || "").trim();
  if (!rawRoot) {
    const cfg = path.join(home, ".config", "grill-with-senju", "design-wiki");
    const cst = fs.lstatSync(cfg);
    if (cst.isSymbolicLink() || !cst.isFile() || cst.size > 4096) die("invalid design-wiki config");
    rawRoot = fs.readFileSync(cfg, "utf8").split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith("#")) || "";
  }
  if (!rawRoot) die("no OKF bundle configured");
  const expanded = rawRoot === "~" ? home : rawRoot.startsWith("~/") ? path.join(home, rawRoot.slice(2)) : rawRoot;
  const resolvedRoot = path.resolve(expanded);
  const rst = fs.lstatSync(resolvedRoot);
  if (rst.isSymbolicLink() || !rst.isDirectory()) die("bundle root must be a non-symlink directory");
  const realRoot = fs.realpathSync(resolvedRoot);
  const forbidden = ["/etc", "/proc", "/sys", "/dev", path.join(home, ".ssh"), path.join(home, ".aws"), path.join(home, ".gnupg"), path.join(home, ".config")];
  for (const p of [resolvedRoot, realRoot]) {
    for (const f of forbidden) {
      if (p === f || p.startsWith(f + path.sep)) die("bundle root points into a forbidden directory");
    }
    if (p.split(path.sep).some((seg) => seg === ".git" || seg === "node_modules")) die("bundle root contains forbidden segment");
  }

  // Verify root index.md declares okf_version: "0.3" (fail closed before writing)
  const rootIdxPath = path.join(realRoot, "index.md");
  const idxLst = fs.lstatSync(rootIdxPath);
  if (idxLst.isSymbolicLink() || !idxLst.isFile() || idxLst.size > 524288) die("root index.md missing, symlink, or >512 KiB");
  const idxText = fs.readFileSync(fs.realpathSync(rootIdxPath), "utf8");
  const fmMatch = idxText.match(/^---\r?\n([\s\S]{0,16384}?)\r?\n---(?:\r?\n|$)/);
  if (!fmMatch || !/^okf_version:\s*["'\'']?0\.3["'\'']?\s*$/m.test(fmMatch[1]) || /!!/.test(fmMatch[1])) {
    die("root index.md missing valid okf_version: \"0.3\" frontmatter");
  }

  if (!rel || rel.includes("\0") || rel.includes("\\") || rel.startsWith("/") || rel.includes(":") || /["<>]/.test(rel) || /%[0-9a-fA-F]{2}/.test(rel)) die("invalid rel path");
  const segs = rel.split("/");
  let cur = realRoot;
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    if (!seg || seg === "." || seg === ".." || seg.startsWith(".") || seg === "node_modules") die("forbidden segment");
    cur = path.join(cur, seg);
    const isLeaf = i === segs.length - 1;
    if (!isLeaf || mode === "UPDATE") {
      const st = fs.lstatSync(cur);
      if (st.isSymbolicLink()) die("symlink rejected");
      if (isLeaf && !st.isFile()) die("UPDATE target must be a regular file");
      if (!isLeaf && !st.isDirectory()) die("intermediate segment is not a directory");
    }
  }
  const parentReal = fs.realpathSync(path.dirname(cur));
  if (parentReal !== realRoot && !parentReal.startsWith(realRoot + path.sep)) die("parent escapes bundle root");

  // Bounded stdin read (never allocate past cap + 1 bytes)
  const cap = (rel === "index.md" || rel === "log.md" || rel.endsWith("/index.md")) ? 524288 : 262144;
  const chunks = [];
  let total = 0;
  const buf = Buffer.alloc(16384);
  for (;;) {
    const n = fs.readSync(0, buf, 0, buf.length, null);
    if (n === 0) break;
    total += n;
    if (total > cap) die("payload exceeds byte cap");
    chunks.push(Buffer.from(buf.subarray(0, n)));
  }
  const payload = Buffer.concat(chunks, total);

  if (mode === "CREATE") {
    const fd = fs.openSync(cur, "wx", 0o644);
    try { fs.writeFileSync(fd, payload); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  } else {
    const realTarget = fs.realpathSync(cur);
    if (!realTarget.startsWith(realRoot + path.sep)) die("target escapes bundle root");
    const tmp = path.join(parentReal, ".okf-tmp-" + crypto.randomBytes(12).toString("hex"));
    const fd = fs.openSync(tmp, "wx", 0o600);
    try {
      fs.writeFileSync(fd, payload);
      fs.fsyncSync(fd);
    } catch (e) {
      try { fs.unlinkSync(tmp); } catch {}
      throw e;
    } finally {
      fs.closeSync(fd);
    }
    try {
      fs.renameSync(tmp, realTarget);
    } catch (e) {
      try { fs.unlinkSync(tmp); } catch {}
      throw e;
    }
  }
  process.stdout.write("okf-write ok: " + mode + " " + rel + "\n");
} catch (err) {
  die(err && err.message ? err.message : String(err));
}
' "CREATE" "presets/example-preset.md" < /path/to/approved-draft.md
```
