import { describe, expect, test } from "bun:test";
import {
  clearUnreadErrors,
  createErrorBridgeGate,
  DIAGNOSTICS_DEDUPE_WINDOW_MS,
  DIAGNOSTICS_MAX_PER_MINUTE,
  DIAGNOSTICS_RATE_WINDOW_MS,
  extractLogCategories,
  filterDeskLogEntries,
  formatIssueReportMarkdown,
  formatLogsAsMarkdown,
  getUnreadErrorCount,
  MAX_ISSUE_LOG_CHARS,
  MAX_ISSUE_LOG_LINES,
  parseDeskLogEntries,
  recordUnreadError,
  sanitizeDiagnosticsText,
  setDiagnosticsAppLocked,
  subscribeUnreadErrors,
} from "./diagnostics";

describe("parseDeskLogEntries & filterDeskLogEntries", () => {
  const sampleLines = [
    "2026-12-08T18:00:00Z [INFO] [desk] Booted Valdorian Desk",
    "2026-12-08T18:00:02Z [WARN] [hermes] Slow gateway response",
    "2026-12-08T18:00:05Z [ERROR] [room:library] Render crash",
    "    at Reader (src/Reader.tsx:42:11)",
    "    at RoomErrorBoundary (src/components/RoomErrorBoundary.tsx:18:5)",
    "2026-12-08T18:00:09Z [INFO] [desk] Recovered cleanly",
  ];

  test("classifies INFO, WARN, and ERROR lines and inherits level for stack-trace continuations", () => {
    const entries = parseDeskLogEntries(sampleLines);
    expect(entries.map((entry) => entry.level)).toEqual([
      "INFO",
      "WARN",
      "ERROR",
      "ERROR",
      "ERROR",
      "INFO",
    ]);
  });

  test("defaults unrecognized leading lines to INFO", () => {
    const entries = parseDeskLogEntries(["orphan startup line", "2026-12-08T18:00:01Z [WARN] [mcp] retry"]);
    expect(entries.map((entry) => entry.level)).toEqual(["INFO", "WARN"]);
  });

  test("filters entries by severity while preserving ALL order", () => {
    const entries = parseDeskLogEntries(sampleLines);
    expect(filterDeskLogEntries(entries, "ALL")).toHaveLength(6);
    expect(filterDeskLogEntries(entries, "INFO")).toHaveLength(2);
    expect(filterDeskLogEntries(entries, "WARN")).toHaveLength(1);
    expect(filterDeskLogEntries(entries, "ERROR")).toHaveLength(3);
  });

  test("extracts [source] category, inherits on continuations, and filters by category + keyword", () => {
    const entries = parseDeskLogEntries(sampleLines);
    expect(entries.map((entry) => entry.category)).toEqual([
      "desk",
      "hermes",
      "room:library",
      "room:library",
      "room:library",
      "desk",
    ]);
    expect(extractLogCategories(entries)).toEqual(["desk", "hermes", "room:library"]);
    expect(filterDeskLogEntries(entries, "ALL", { category: "hermes" })).toHaveLength(1);
    expect(filterDeskLogEntries(entries, "ERROR", { category: "room:library", keyword: "reader" })).toHaveLength(1);
  });
});

describe("sanitizeDiagnosticsText", () => {
  test("scrubs Linux/macOS/Windows home paths, private/CGNAT IPs, URL creds, headers, cookies, and tokens", () => {
    const linuxHome = ["", "home", "alice"].join("/");
    const macHome = ["", "Users", "bob"].join("/");
    const lanA = [10, 0, 0, 5].join(".");
    const lanB = [192, 168, 1, 50].join(".");
    const lanC = [172, 16, 4, 2].join(".");
    const linkLocal = [169, 254, 169, 254].join(".");
    const cgnatIp = [100, 64, 12, 5].join(".");
    const mappedV4 = [192, 168, 1, 9].join(".");
    const fakeGh = ["ghp", "_1234567890abcdefghij123456"].join("");
    const fakeSk = ["sk", "-abcdefghijklmnop1234"].join("");

    expect(sanitizeDiagnosticsText(`${linuxHome}/.local/share/valdorian.desk/logs/desk.log`)).toBe(
      "<HOME>/.local/share/valdorian.desk/logs/desk.log",
    );
    expect(sanitizeDiagnosticsText(`${macHome}/Library/Logs/desk.log`)).toBe(
      "<HOME>/Library/Logs/desk.log",
    );
    expect(sanitizeDiagnosticsText("C:\\Users\\carol\\AppData\\desk.log")).toBe(
      "<HOME>\\AppData\\desk.log",
    );
    expect(sanitizeDiagnosticsText("C:\\\\Users\\\\carol\\\\desk.log")).toBe(
      "<HOME>\\\\desk.log",
    );

    // Private / link-local / CGNAT IPv4 & IPv6 scrubbed; loopback preserved
    expect(
      sanitizeDiagnosticsText(
        `hosts: ${lanA} ${lanB} ${lanC} ${linkLocal} ${cgnatIp} 127.0.0.1`,
      ),
    ).toBe("hosts: <PRIVATE_IP> <PRIVATE_IP> <PRIVATE_IP> <PRIVATE_IP> <PRIVATE_IP> 127.0.0.1");
    expect(sanitizeDiagnosticsText(`v6: ::FFFF:${mappedV4} FE80::1%eth0 fd12:3456::1 ::1`)).toBe(
      "v6: <PRIVATE_IP> <PRIVATE_IP> <PRIVATE_IP> ::1",
    );

    // URL credentials scrubbed while @user path segments stay intact
    expect(sanitizeDiagnosticsText("https://alice:hunter2@git.example.com/@alice/repo?token=abc123&api_key=xyz")).toBe(
      "https://<REDACTED>@git.example.com/@alice/repo?token=<REDACTED>&api_key=<REDACTED>",
    );

    // Multi-cookie, JSON-quoted auth headers, env vars, and known prefixes scrubbed
    expect(sanitizeDiagnosticsText("Cookie: theme=dark; session_id=supersecret")).toBe(
      "Cookie: <REDACTED>",
    );
    expect(sanitizeDiagnosticsText('{"Authorization": "Basic dXNlcjpwYXNz", "Cookie": "a=1; b=2"}')).toBe(
      '{"Authorization": "Basic <REDACTED>", "Cookie": "<REDACTED>"}',
    );
    expect(sanitizeDiagnosticsText('API_SERVER_KEY="mysecretvalue" Bearer abcdef123456')).toBe(
      'API_SERVER_KEY="<REDACTED>" Bearer <REDACTED>',
    );
    expect(sanitizeDiagnosticsText(`${fakeGh} ${fakeSk}`)).toBe(
      "<REDACTED> <REDACTED>",
    );

    // Normal identifiers are NOT corrupted
    expect(sanitizeDiagnosticsText("desk-settings ask-diablo token expired")).toBe(
      "desk-settings ask-diablo token expired",
    );

    // Phase 4 auth, TOTP, and recovery key patterns are scrubbed
    expect(
      sanitizeDiagnosticsText(
        '{"access_token":"abc.def.ghi","refresh_token":"rt_secret","totp_secret":"JBSWY3DPEHPK3PXP","backup_codes":["1234-5678"],"bootstrap_token":"boot123"}',
      ),
    ).toBe(
      '{"access_token":"<REDACTED>","refresh_token":"<REDACTED>","totp_secret":"<REDACTED>","backup_codes":["<REDACTED>"],"bootstrap_token":"<REDACTED>"}',
    );
    expect(
      sanitizeDiagnosticsText(
        "Key: VALD-01234-56789-ABCDE-FGHJK-MNPQR-STVWX-YZ012-34567-89ABC-DEFGH-JKL",
      ),
    ).toBe("Key: <REDACTED>");
  });
});

describe("formatLogsAsMarkdown & formatIssueReportMarkdown", () => {
  test("scrubs logs and uses safe backtick fences + escapes closing details tags", () => {
    const linuxHome = ["", "home", "alice"].join("/");
    const lanIp = [10, 0, 0, 5].join(".");
    const md = formatLogsAsMarkdown(`${linuxHome}/desk.log`, [
      `error \`\`\` injection </details > from ${lanIp}`,
    ]);
    expect(md).toContain("<HOME>/desk.log");
    expect(md).toContain("<PRIVATE_IP>");
    expect(md).toContain("````text");
    expect(md).toContain("<\\/details>");
    expect(md).not.toContain(linuxHome);
    expect(md).not.toContain(lanIp);
  });

  test("formats scrubbed GitHub/Forgejo issue report and caps tail at 80 lines / 16 KiB", () => {
    const linuxHome = ["", "home", "alice"].join("/");
    const lanIp = [192, 168, 1, 9].join(".");
    const manyLines = Array.from({ length: MAX_ISSUE_LOG_LINES + 20 }, (_, i) =>
      `2026-12-09T00:00:00Z [ERROR] line-${i} from ${linuxHome}/app`,
    );
    const report = formatIssueReportMarkdown({
      title: `Hover lag on ${linuxHome}`,
      summary: `Slow on ${lanIp}`,
      steps: "1. Open Boards",
      expected: "Fast",
      actual: "Slow",
      appVersion: "0.2.1",
      logPath: `${linuxHome}/.local/share/valdorian.desk/logs/desk.log`,
      lines: manyLines,
      userAgent: "Linux Test",
    });
    expect(report).toContain("# Hover lag on <HOME>");
    expect(report).toContain("Slow on <PRIVATE_IP>");
    expect(report).toContain("...(truncated)");
    expect(report).toContain(`line-${MAX_ISSUE_LOG_LINES + 19}`);
    expect(report).not.toContain("line-0 ");
    expect(report).not.toContain(linuxHome);

    const hugeLine = "x".repeat(MAX_ISSUE_LOG_CHARS + 500);
    const capped = formatIssueReportMarkdown({
      title: "",
      summary: "",
      steps: "",
      expected: "",
      actual: "",
      appVersion: "0.2.1",
      logPath: `${linuxHome}/desk.log`,
      lines: [hugeLine],
      userAgent: "Linux Test",
    });
    expect(capped).toContain("# Bug Report");
    expect(capped).toContain("...(truncated)");
  });

  test("includes strictly boolean/enum System Health summary block when provided", () => {
    const report = formatIssueReportMarkdown({
      title: "Health check",
      summary: "Test",
      steps: "1. Open settings",
      expected: "Clean",
      actual: "Clean",
      appVersion: "0.3.0",
      logPath: ["", "home", "alice", "desk.log"].join("/"),
      lines: [],
      userAgent: "Linux Test",
      health: {
        appLock: "enabled",
        sync: "active",
        mcp: "ok",
        hermesAgentsConfigured: 2,
        recentErrors: 1,
      },
    });
    expect(report).toContain("## System Health");
    expect(report).toContain("- **App lock:** enabled");
    expect(report).toContain("- **Sync:** active");
    expect(report).toContain("- **Desk MCP:** ok");
    expect(report).toContain("- **Hermes agents configured:** 2");
    expect(report).toContain("- **Recent unread errors:** 1");
  });
});

describe("global error bridge gate & unread error counter", () => {
  test("deduplicates identical (source, message) within 5 seconds and allows after window", () => {
    const gate = createErrorBridgeGate();
    const t0 = 1_000_000;
    expect(gate.shouldEmit("window", "TypeError: boom", t0)).toBe(true);
    expect(gate.shouldEmit("window", "TypeError: boom", t0 + 1_000)).toBe(false);
    expect(gate.shouldEmit("promise", "TypeError: boom", t0 + 1_000)).toBe(true);
    expect(gate.shouldEmit("window", "TypeError: boom", t0 + DIAGNOSTICS_DEDUPE_WINDOW_MS)).toBe(true);
  });

  test("enforces hard 20 events/minute rate cap and recovers after 60 seconds", () => {
    const gate = createErrorBridgeGate();
    const t0 = 2_000_000;
    for (let i = 0; i < DIAGNOSTICS_MAX_PER_MINUTE; i += 1) {
      expect(gate.shouldEmit("window", `err-${i}`, t0 + i * 10)).toBe(true);
    }
    expect(gate.shouldEmit("window", "err-overflow", t0 + 5_000)).toBe(false);
    expect(
      gate.shouldEmit("window", "err-after-window", t0 + DIAGNOSTICS_RATE_WINDOW_MS + 500),
    ).toBe(true);
  });

  test("tracks unread error count and notifies subscribers cleanly", () => {
    clearUnreadErrors();
    setDiagnosticsAppLocked(false);
    const seen: number[] = [];
    const unsubscribe = subscribeUnreadErrors((count) => seen.push(count));
    expect(getUnreadErrorCount()).toBe(0);
    recordUnreadError();
    recordUnreadError();
    expect(getUnreadErrorCount()).toBe(2);
    clearUnreadErrors();
    expect(getUnreadErrorCount()).toBe(0);
    unsubscribe();
    recordUnreadError();
    expect(seen).toEqual([1, 2, 0]);
    clearUnreadErrors();
  });
});
