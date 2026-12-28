# Tier 2 — Sandboxed Native Compiled Binary Fuzz (`desktop-native`)

Dev-preview fuzzing alone cannot validate native IPC boundaries, real embedded databases (WAL mode, migrations, foreign keys), custom URI schemes, strict CSP enforcement, native webviews, local file I/O, audio pipelines, or OS updaters. Tier 2 drives the **real compiled desktop binary** inside isolated per-worker sandboxes.

## Worker Limits & Modes

- **Headless Swarm Mode (default):** `1–8` parallel off-screen sandboxed workers (sized per `SKILL.md` §3 hardware table). Audio muted so parallel instances never emit overlapping sound.
- **Windowed / Watch Mode (explicit opt-in):** `1–4` visible sandboxed windows for developers who want to watch live runs. Optionally route windows to a secondary virtual desktop or monitor if the user's OS/window manager supports it.
- **Optional BYO Machine-Local Runner:** Check `skills/fuzz-gate/byo-runner-contract.md` before building an ad-hoc launcher to see if the user has configured a local sandbox harness via `SENJU_FUZZ_RUNNER` or `~/.config/grill-with-senju/fuzz-runner`.

## OS-Neutral Native Sandbox Contract

Every Tier 2 worker **must** uphold these isolation invariants:

1. **Throwaway per-worker directories:** Fresh isolated data, config, cache, and state directories under OS temp for each worker — never point at live user profiles or real app data.
2. **Zero secret copying:** Never copy `secrets/`, `.env`, OS keychains, SSH/API tokens, or runtime lock/socket directories into worker sandboxes.
3. **Safe seed snapshots:** Create read-only or copied seed databases strictly via safe online backup APIs (per `skills/database-standards/SKILL.md`) or synthetic seed generators — never raw OS copies of a live WAL database.
4. **Muted audio:** Disable or redirect audio output on headless and multi-worker runs.
5. **Loopback-only driver ports:** Assign one unique `127.0.0.1` / `::1` port per worker (never `0.0.0.0`).
6. **Clean teardown:** Terminate worker processes, drivers, and virtual displays cleanly and remove throwaway temp directories on exit or error.

## Platform-Neutral Isolation Guidance

- **Linux:** Combine OS mount/namespace isolation (e.g., Bubblewrap with read-only `/` and empty `tmpfs` over sensitive home subdirectories) + a headless virtual display (headless Wayland compositor or `Xvfb`) + W3C WebDriver / Playwright / Electron driver. See `skills/desktop-os-nuances/SKILL.md` for WebKitGTK/Wayland runtime traps.
- **macOS:** Isolate `HOME` and `TMPDIR`, assign a per-worker app profile/container directory, and drive via platform WebDriver, Playwright, or Accessibility automation.
- **Windows:** Isolate `USERPROFILE`, `LOCALAPPDATA`, `APPDATA`, and `TEMP`, assign a distinct WebView2 user-data folder per worker, and drive via WebDriver or Playwright.

## Copyable W3C WebDriver Probe Pattern

For WebDriver-backed desktop shells (no bundled script required — use `redirect: "error"` and validate loopback `driverUrl` per `byo-runner-contract.md`):

```js
// Minimal loopback W3C WebDriver probe (Node 20+, zero dependencies)
function assertLoopbackDriverUrl(raw) {
  const u = new URL(raw);
  const port = Number(u.port);
  if (
    u.protocol !== "http:" ||
    u.username !== "" ||
    u.password !== "" ||
    u.search !== "" ||
    u.hash !== "" ||
    (u.hostname !== "127.0.0.1" && u.hostname !== "[::1]") ||
    u.port === "" ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    throw new Error("Refusing invalid or non-loopback driverUrl");
  }
  return u;
}

async function wd(baseUrl, method, urlPath, body) {
  const u = assertLoopbackDriverUrl(baseUrl);
  const target = new URL(urlPath, u);
  if (
    target.origin !== u.origin ||
    target.username !== "" ||
    target.password !== "" ||
    target.pathname.split("/").includes("..")
  ) {
    throw new Error("Refusing WebDriver request outside loopback driver origin");
  }
  const res = await fetch(target, {
    method,
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`WD ${res.status}: ${JSON.stringify(data)}`);
  return data.value;
}

// 1) Open session (adapt capabilities to your shell/driver)
// const { sessionId } = await wd(driverUrl, "POST", "/session", { capabilities: { alwaysMatch: { ... } } });

// 2) Install runtime error hook via /session/${sid}/execute/sync
const HOOK_JS = `
  window.__fuzzErrors = window.__fuzzErrors || [];
  if (!window.__fuzzHooked) {
    window.__fuzzHooked = true;
    addEventListener("error", (e) => window.__fuzzErrors.push("ERR: " + (e.message || e)));
    addEventListener("unhandledrejection", (e) => window.__fuzzErrors.push("REJ: " + String(e.reason)));
    const orig = console.error.bind(console);
    console.error = (...a) => { window.__fuzzErrors.push("CONSOLE: " + a.map(String).join(" ")); orig(...a); };
  }
  return { errors: window.__fuzzErrors.slice(), w: innerWidth, h: innerHeight };
`;

// 3) Screenshot to ephemeral OS temp dir: GET /session/${sid}/screenshot -> write Buffer.from(b64, "base64")
// 4) Always tear down: DELETE /session/${sid}
```

## Native-Specific Checks

1. **Cold-start empty DB** (at least 1 worker) and **migration continuity** against preserved older synthetic schema fixtures (verify backup creation, zero data loss, and DB integrity checks).
2. **Real embedded DB integrity** at teardown (`PRAGMA integrity_check`, `PRAGMA foreign_key_check`, or engine equivalent).
3. **Custom URI / CSP / sandbox enforcement** (external navigation denied, no raw HTML/script execution, invalid asset paths rejected).
4. **Offline / unreachable external service resilience** (fast-fail timeouts, no hung spinners, clean recovery).
5. **Paired Truth-Check:** Compare findings directly against Tier 1 results to separate `[PROD]` native failures from `[PREVIEW-ONLY]` browser-adapter gaps.
