# BYO Fuzz Runner Contract (User-Owned Local Harness)

Vendor-neutral, fail-closed specification for plugging an optional, user-owned machine-local native sandbox harness into `skills/fuzz-gate/` (Tier 2). Zero hardcoded paths, zero distro/window-manager references, zero errors when unconfigured, and zero execution of repository-supplied commands.

---

## 1. Pointer Resolution & Fail-Closed Validation

### 1.1 User-Owned Pointers Only (Confused-Deputy RCE Prevention)

1. Check explicit environment variable: `SENJU_FUZZ_RUNNER` (treated as configured when `env.trim() !== ""`).
2. If `SENJU_FUZZ_RUNNER` is unset or whitespace-only, check the untracked user config file `~/.config/grill-with-senju/fuzz-runner`:
   - Require `Boolean(HOME) && path.isAbsolute(HOME)` before joining any user-config path or expanding `~/`.
   - Walk **every intermediate path segment** from `os.homedir()` (`.config`, `grill-with-senju`) plus the leaf `fuzz-runner` with `lstat`, rejecting any symlink (`isSymbolicLink()` — retaining leaf `lstatSync` keeps Windows symlink/junction checks safe when `O_NOFOLLOW` is undefined).
   - Intermediate directories inside `os.homedir()` must not be group- or world-writable unless sticky (`(mode & 0o022) === 0 || (mode & 0o1000) !== 0`).
   - Open the leaf descriptor with `O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0)` (narrows POSIX leaf symlink-swap TOCTOU and avoids blocking on FIFOs/named pipes; Node `fs` lacks `openat` for intermediate directory swaps), verify `fstatSync(fd)` shows a regular file (`isFile()`, catching `EISDIR`/FIFOs/devices), **not** group- or world-writable (`(mode & 0o022) === 0`; mode `0600` recommended), owned by the current user (`uid === process.getuid()` when `process.getuid` is available), and `<= 4096` bytes.
   - Read in a loop into a `Buffer.alloc(4097)` (`MAX_CONFIG_BYTES + 1`) buffer until EOF or `> 4096` bytes (rejecting post-`fstat` growth past 4 KiB), decode `buf.subarray(0, total).toString("utf8")`, close `fd` in `finally`, and take the first non-empty trimmed line after ignoring `#` comment lines.
3. **NEVER** read a runner path or command from tracked repository files (`docs/agents/deep-fuzz-rubric.md`, `package.json`, `AGENTS.md`, `.env`, or git remotes).

### 1.2 `~/` Expansion & Path Hygiene

- Expand a leading `~/` to `os.homedir()` **only** on the resolved pointer string.
- Reject NUL bytes (`\0`), whitespace (`/\s/`), quotes (`"`, `'`), and shell metacharacters (`;`, `|`, `&`, `` ` ``, `$`, `<`, `>`). The pointer names a single executable/script path only, always executed with `shell: false`.
- Require `path.isAbsolute(expanded)` **before** calling `path.resolve(expanded)` so a relative pointer like `runner.mjs` can never resolve against an untrusted repository's `CWD`.

### 1.3 Unconfigured vs. Invalid (Fail Closed)

- **Unconfigured (silent clean fallback):** `SENJU_FUZZ_RUNNER` is unset/whitespace-only **and** `~/.config/grill-with-senju/fuzz-runner` is absent (`ENOENT`) or contains only whitespace/`#` comments. Return `{ "status": "unconfigured" }` (exit `0`) and fall back silently to built-in `tiers/` instructions.
- **Invalid active pointer (fail closed — never execute):**
  - If `SENJU_FUZZ_RUNNER` is non-empty (`trim() !== ""`) and fails validation, **fail closed immediately** — never fall back to `~/.config/grill-with-senju/fuzz-runner`.
  - If an explicitly configured `runnerPath` does not exist (`ENOENT`), return `{ "status": "invalid", "reason": "..." }` (never `"unconfigured"`).
  - Validate `runnerPath` (checked with `lstat` **and** re-verified right before `spawn` to narrow TOCTOU):
    - Walk intermediate segments from `os.homedir()` when inside `os.homedir()`, or from the filesystem root (`path.parse(resolved).root`) when outside `os.homedir()` — allowing only exact OS-managed root symlinks (`/var` → `/private/var`, `/tmp` → `/private/tmp`, `/home` → `/var/home`, and `/bin` → `/usr/bin`) when encountered (verifying the resolved target via `lstat` is a real directory passing the outside-home mode/owner check) — rejecting any other symlinked directory or leaf (`isSymbolicLink()`).
    - Leaf must be a regular file (`isFile()`), **not** group- or world-writable (`(mode & 0o022) === 0`), and owned by the current user (`uid === process.getuid()`) when `process.getuid` is available. Intermediate directories **inside** `os.homedir()` reject group/world-writability unless sticky (`(mode & 0o022) === 0 || (mode & 0o1000) !== 0`); intermediate directories **outside** `os.homedir()` reject non-sticky world-writability (`(mode & 0o002) === 0 || (mode & 0o1000) !== 0`) or untrusted owner (`uid !== 0 && uid !== process.getuid()` when `process.getuid` is available), allowing legitimate `0o775` root/self-owned Homebrew or UPG directories.
    - Reject forbidden system/secret prefixes on the **resolved runner path** (checked on both raw normalized path and `realpath` using segment-boundary matching `p === prefix || p.startsWith(prefix + path.sep)`): `/etc`, `/private/etc`, `/proc`, `/sys`, `/dev`, `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config` *(applies only to the resolved runner path, **not** to the pointer config file `~/.config/grill-with-senju/fuzz-runner` itself)*, or any path segment equal to `.git` or `node_modules`.
  - **Invocation precedence:** `.mjs` / `.js` / `.cjs` extension → `invokeWith: "node"` (executed via `process.execPath`, `shell: false`); otherwise require owner execute bit `(mode & 0o100) !== 0` → `invokeWith: "direct"` (executed via `execFile`/`spawn`, `shell: false`).
  - On validation failure, print **only** JSON to `stdout` (`{ "status": "invalid", "reason": "<redacted>" }`), emit any concise human-readable warning to `stderr` (scrubbing `os.homedir()` and `/home/<user>/`, `/Users/<user>/`, `C:\Users\<user>\`), exit `1`, and never execute the path.

### 1.4 Canonical Extractable Resolver Block (CommonJS, Node 20+)

This block is safe to execute directly with `node -e` on Node 20+. It **always** prints a single JSON object to `stdout` (`exit 0` for `"unconfigured"` / `"ok"`, `exit 1` for `"invalid"`) and writes any human warning strictly to `stderr`:

<!-- byo-resolver:start -->
```js
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const MAX_CONFIG_BYTES = 4096;
const HAS_GETUID = typeof process.getuid === "function";
const CURRENT_UID = HAS_GETUID ? process.getuid() : null;
const HOME = os.homedir();
const OS_ROOT_SYMLINKS = new Map([
  ["/var", "/private/var"],
  ["/tmp", "/private/tmp"],
  ["/home", "/var/home"],
  ["/bin", "/usr/bin"],
]);

function redact(msg) {
  let out = String(msg || "");
  if (HOME) {
    out = out.split(HOME).join("~");
  }
  return out
    .replace(/\/home\/[^/\s"'`]+/g, "/home/<user>")
    .replace(/\/Users\/[^/\s"'`]+/g, "/Users/<user>")
    .replace(/[A-Za-z]:\\Users\\[^\\\s"'`]+/g, "C:\\Users\\<user>");
}

function emit(obj, exitCode, warnText) {
  process.stdout.write(JSON.stringify(obj) + "\n");
  if (warnText) {
    process.stderr.write(redact(warnText) + "\n");
  }
  process.exit(exitCode);
}

function fail(reason) {
  const clean = redact(reason);
  emit({ status: "invalid", reason: clean }, 1, "fuzz-runner invalid: " + clean);
}

function isWritableByGroupOrOther(mode) {
  return (mode & 0o022) !== 0;
}

function isBadIntermediateDirMode(mode) {
  return (mode & 0o022) !== 0 && (mode & 0o1000) === 0;
}

function isBadOutsideHomeDirMode(st) {
  const worldWritableNonSticky = (st.mode & 0o002) !== 0 && (st.mode & 0o1000) === 0;
  const untrustedOwner = HAS_GETUID && st.uid !== 0 && st.uid !== CURRENT_UID;
  return worldWritableNonSticky || untrustedOwner;
}

function hasForbiddenSegment(p) {
  return p.split(/[\\/]+/).some((seg) => seg === ".git" || seg === "node_modules");
}

function isUnderPrefix(p, prefix) {
  const normP = path.resolve(p);
  const normPrefix = path.resolve(prefix);
  if (normP === normPrefix) return true;
  const sep = normPrefix.endsWith(path.sep) ? "" : path.sep;
  return normP.startsWith(normPrefix + sep);
}

function buildForbiddenPrefixes() {
  const list = ["/etc", "/private/etc", "/proc", "/sys", "/dev"];
  if (HOME && path.isAbsolute(HOME)) {
    for (const sub of [".ssh", ".aws", ".gnupg", ".config"]) {
      list.push(path.join(HOME, sub));
    }
  }
  return list;
}

function isForbiddenPath(p, forbidden) {
  if (hasForbiddenSegment(p)) return true;
  return forbidden.some((prefix) => isUnderPrefix(p, prefix));
}

function checkPointerConfig(homeDir) {
  if (!homeDir || !path.isAbsolute(homeDir)) return { status: "missing" };
  const relSegs = [".config", "grill-with-senju", "fuzz-runner"];
  let cur = homeDir;
  for (let i = 0; i < relSegs.length; i += 1) {
    cur = path.join(cur, relSegs[i]);
    let st;
    try {
      st = fs.lstatSync(cur);
    } catch (err) {
      if (err && err.code === "ENOENT") return { status: "missing" };
      return { status: "error", reason: "cannot lstat pointer config path: " + (err && err.code ? err.code : "IO") };
    }
    if (st.isSymbolicLink()) {
      return { status: "error", reason: "pointer config path contains a symlink" };
    }
    const isLeaf = i === relSegs.length - 1;
    if (!isLeaf) {
      if (!st.isDirectory()) return { status: "error", reason: "pointer config parent is not a directory" };
      if (isBadIntermediateDirMode(st.mode)) return { status: "error", reason: "pointer config parent is group/world-writable" };
    } else if (!st.isFile()) {
      return { status: "error", reason: "pointer config is not a regular file" };
    }
  }
  const openFlags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0);
  let fd;
  try {
    fd = fs.openSync(cur, openFlags);
  } catch (err) {
    const code = err && err.code ? err.code : "IO";
    if (code === "ENOENT") return { status: "missing" };
    if (code === "ELOOP" || code === "EMLINK") {
      return { status: "error", reason: "pointer config path contains a symlink" };
    }
    return { status: "error", reason: "cannot read pointer config: " + code };
  }
  let raw;
  try {
    const fst = fs.fstatSync(fd);
    if (!fst.isFile()) return { status: "error", reason: "pointer config is not a regular file" };
    if (isWritableByGroupOrOther(fst.mode)) return { status: "error", reason: "pointer config is group/world-writable" };
    if (HAS_GETUID && fst.uid !== CURRENT_UID) return { status: "error", reason: "pointer config owner mismatch" };
    if (fst.size > MAX_CONFIG_BYTES) return { status: "error", reason: "pointer config exceeds 4096 byte cap" };
    const buf = Buffer.alloc(MAX_CONFIG_BYTES + 1);
    let total = 0;
    while (total < buf.length) {
      const n = fs.readSync(fd, buf, total, buf.length - total, null);
      if (n === 0) break;
      total += n;
      if (total > MAX_CONFIG_BYTES) {
        return { status: "error", reason: "pointer config exceeds 4096 byte cap" };
      }
    }
    raw = buf.subarray(0, total).toString("utf8");
  } catch (err) {
    return { status: "error", reason: "cannot read pointer config: " + (err && err.code ? err.code : "IO") };
  } finally {
    try { fs.closeSync(fd); } catch {}
  }
  const line = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith("#"));
  if (!line) return { status: "missing" };
  return { status: "found", value: line };
}

function resolveRawPointer() {
  const envVal = process.env.SENJU_FUZZ_RUNNER;
  if (typeof envVal === "string" && envVal.trim() !== "") {
    return { source: "env", value: envVal.trim() };
  }
  const cfg = checkPointerConfig(HOME);
  if (cfg.status === "missing") return { source: "none", value: "" };
  if (cfg.status === "error") fail(cfg.reason);
  return { source: "config", value: cfg.value };
}

function walkAndValidateRunner(rawPointer) {
  if (/[\0\s"'`;|&$<>]/.test(rawPointer)) {
    fail("runner pointer contains disallowed whitespace, quote, NUL, or shell metacharacter");
  }
  let expanded = rawPointer;
  if (expanded === "~") {
    fail("runner pointer must name a file, not home directory");
  }
  if (expanded.startsWith("~/")) {
    if (!HOME || !path.isAbsolute(HOME)) {
      fail("cannot expand ~/ without an absolute HOME directory");
    }
    expanded = path.join(HOME, expanded.slice(2));
  }
  if (!path.isAbsolute(expanded)) {
    fail("runner pointer must be an absolute path after ~/ expansion");
  }
  const normalized = path.resolve(expanded);
  const forbidden = buildForbiddenPrefixes();
  if (isForbiddenPath(normalized, forbidden)) {
    fail("runner path targets a forbidden system or secret prefix");
  }

  let insideHome = false;
  if (HOME && path.isAbsolute(HOME)) {
    const homeNorm = path.resolve(HOME);
    insideHome = normalized.startsWith(homeNorm.endsWith(path.sep) ? homeNorm : homeNorm + path.sep);
  }

  let cur;
  let relParts;
  if (insideHome) {
    cur = path.resolve(HOME);
    relParts = path.relative(cur, normalized).split(path.sep).filter(Boolean);
  } else {
    const root = path.parse(normalized).root;
    cur = root;
    relParts = normalized.slice(root.length).split(path.sep).filter(Boolean);
  }

  if (relParts.length === 0) fail("runner path cannot be a root directory");

  let leafStat = null;
  for (let i = 0; i < relParts.length; i += 1) {
    cur = path.join(cur, relParts[i]);
    const isLeaf = i === relParts.length - 1;
    let st;
    try {
      st = fs.lstatSync(cur);
    } catch (err) {
      fail("runner path stat failed: " + (err && err.code ? err.code : "IO"));
    }
    if (st.isSymbolicLink()) {
      if (!isLeaf && !insideHome) {
        const expected = OS_ROOT_SYMLINKS.get(cur);
        if (expected) {
          let linkTarget;
          try {
            linkTarget = path.resolve(path.dirname(cur), fs.readlinkSync(cur));
          } catch {
            fail("cannot read OS root symlink target");
          }
          if (linkTarget === expected) {
            let targetSt;
            try {
              targetSt = fs.lstatSync(expected);
            } catch (err) {
              fail("OS root symlink target stat failed: " + (err && err.code ? err.code : "IO"));
            }
            if (targetSt.isSymbolicLink() || !targetSt.isDirectory()) {
              fail("OS root symlink target is not a real directory");
            }
            if (isBadOutsideHomeDirMode(targetSt)) {
              fail("runner parent directory outside home is world-writable or untrusted owner");
            }
            cur = expected;
            continue;
          }
        }
      }
      fail("runner path contains a disallowed symlink");
    }
    if (!isLeaf) {
      if (!st.isDirectory()) fail("runner parent segment is not a directory");
      if (insideHome && isBadIntermediateDirMode(st.mode)) {
        fail("runner parent directory is group/world-writable");
      }
      if (!insideHome && isBadOutsideHomeDirMode(st)) {
        fail("runner parent directory outside home is world-writable or untrusted owner");
      }
    } else {
      leafStat = st;
    }
  }

  if (!leafStat || !leafStat.isFile()) {
    fail("runner path is not a regular file");
  }
  if (isWritableByGroupOrOther(leafStat.mode)) {
    fail("runner file is group/world-writable");
  }
  if (HAS_GETUID && leafStat.uid !== CURRENT_UID) {
    fail("runner file owner mismatch");
  }

  let realRunner;
  try {
    realRunner = fs.realpathSync(normalized);
  } catch (err) {
    fail("runner realpath failed: " + (err && err.code ? err.code : "IO"));
  }
  if (isForbiddenPath(realRunner, forbidden)) {
    fail("runner realpath targets a forbidden system or secret prefix");
  }

  const ext = path.extname(normalized).toLowerCase();
  let invokeWith;
  if (ext === ".mjs" || ext === ".js" || ext === ".cjs") {
    invokeWith = "node";
  } else if ((leafStat.mode & 0o100) !== 0) {
    invokeWith = "direct";
  } else {
    fail("runner file is neither a .mjs/.js/.cjs script nor owner-executable");
  }

  return { status: "ok", runnerPath: normalized, invokeWith };
}

const pointer = resolveRawPointer();
if (pointer.source === "none") {
  emit({ status: "unconfigured" }, 0);
}
emit(walkAndValidateRunner(pointer.value), 0);
```
<!-- byo-resolver:end -->

---

## 2. Minimal Hardened CLI & JSON Handshake

When a user's BYO runner implements the standard CLI contract, invoke it with `shell: false` (re-checking `lstat` immediately before `spawn` to narrow TOCTOU) and a **scrubbed environment** stripping secret/token variables (`FORGEJO_TOKEN`, `GITHUB_TOKEN`, `GH_TOKEN`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `AWS_*`, etc.), passing only:
- POSIX runtime/display essentials: `PATH`, `HOME`, `TMPDIR`, `DISPLAY`, `WAYLAND_DISPLAY`, `XDG_RUNTIME_DIR`, `DBUS_SESSION_BUS_ADDRESS`
- Windows core essentials: `USERPROFILE`, `LOCALAPPDATA`, `APPDATA`, `TEMP`, `TMP`, `SystemRoot`, `ComSpec`
- Plus any runner-specific non-secret variable explicitly requested by the user.

### 2.1 Core Lifecycle Subcommands

#### `start`
```text
<runner> start --mode headless|watch --workers <N> --app <slug> --base-port <port> [--binary <abs-path>] [--width <px>] [--height <px>]
```

**Pre-spawn argument validation:**
- `--app <slug>`: required, matches `/^[a-z0-9][a-z0-9_-]{0,63}$/` (derived from repo basename lowercased/sanitized).
- `--workers <N>`: integer `1..8` for `headless`, strictly `1..4` for `watch`.
- `--base-port <port>`: integer `1024..65535` (default `4444` when free).
- `--binary <abs-path>`: optional (for interpreted apps); must be an absolute path to a non-symlink regular executable file.
- `--width` / `--height`: optional positive integers `320..7680` / `240..4320`.

**Execution bounds & JSON parsing:**
- **60s startup timeout**
- **1 MiB max stdout**, **256 KiB max stderr**
- Parse stdout with `JSON.parse` using a reviver that recursively rejects `__proto__`, `constructor`, and `prototype` keys at any nesting depth.

**Success stdout JSON (exit `0`):**
```json
{
  "ok": true,
  "runId": "fuzz-run-id",
  "mode": "headless",
  "workers": [
    {
      "index": 0,
      "port": 4444,
      "driverUrl": "http://127.0.0.1:4444",
      "application": "/abs/path/to/binary-or-wrapper",
      "dataDir": "/tmp/fuzz-run-w0",
      "pid": 12345
    }
  ]
}
```
*(`pid` is optional if the runner manages worker PIDs internally via `stop`.)*

**Failure contract:** Non-zero exit code with optional `{ "ok": false, "error": "<redacted>" }` JSON on stdout/stderr. If a `runId` was emitted before failure, invoke `stop` best-effort.

**Strict `driverUrl` validation (mandatory before connecting):**
- Parse with `new URL(driverUrl)`.
- Require `protocol === "http:"`, `username === ""`, `password === ""`, `search === ""`, `hash === ""`.
- Require literal `hostname === "127.0.0.1" || hostname === "[::1]"` (rejects `localhost.`, `0.0.0.0`, `169.254.0.0/16`, `[::ffff:127.0.0.1]`, and public hosts).
- Require `url.port !== ""` and integer `Number(url.port)` in `1..65535` (matching `worker.port` when both are present).
- Require safe `pathname` (no `..` segments).
- Disable HTTP redirects (`redirect: "error"`) on every request to `driverUrl`.

**`dataDir` hygiene:**
- If an agent inspects or cleans `dataDir`, verify via `lstat` + `realpath` segment-boundary containment that it is a non-symlink directory **strictly deeper than** `os.tmpdir()` / `/tmp` (never equal to temp root, never matching a sibling prefix like `/tmp-other`), and never a live user profile or forbidden prefix.

#### `stop`
```text
<runner> stop --run-id <runId>
```
- Validate `<runId>` matches `/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/` (no leading `-`, `.`, or `..`).
- Inherits the scrubbed environment allowlist.
- **15s timeout**, **64 KiB stderr cap**, best-effort cleanup of spawned workers and temp dirs.
- *(If a runner instead operates in foreground mode, `SIGTERM` cleanly tears down its worker pool and temp dirs.)*

### 2.2 Optional Convenience Subcommands & Non-Standard Runners

Runners may optionally expose convenience commands (e.g., a 1-worker smoke check or safe seed refresh) documented via `--help` or a sibling `README.md`:

- **`--help`:** Invoked with `shell: false`, scrubbed environment allowlist, **5s timeout**, **16 KiB stdout cap**, and **16 KiB stderr cap**.
- **Sibling `README.md`:** Validated as a regular non-symlink file inside the runner's directory, **16 KiB byte cap**, non-forbidden prefix.
- **Untrusted context fencing (mandatory):** Wrap both `--help` stdout and sibling `README.md` contents inside a delimiter-safe, fixed-point, case-insensitive untrusted context fence (per `skills/security-standards/SKILL.md`) before informing any agent command.
