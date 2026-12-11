export type LogLevel = "INFO" | "WARN" | "ERROR";

export type LogLevelFilter = "ALL" | LogLevel;

export type DeskLogEntry = {
  line: string;
  level: LogLevel;
  category: string;
};

export type SystemHealthSummary = {
  appLock: "enabled" | "disabled" | "unknown";
  sync: "active" | "paused" | "disabled" | "unknown";
  mcp: "ok" | "error" | "unknown";
  hermesAgentsConfigured: number;
  recentErrors: number;
};

export type IssueReportInput = {
  title: string;
  summary: string;
  steps: string;
  expected: string;
  actual: string;
  appVersion: string;
  logPath: string;
  lines: readonly string[];
  userAgent?: string;
  health?: SystemHealthSummary;
};

export const MAX_ISSUE_LOG_LINES = 80;
export const MAX_ISSUE_LOG_CHARS = 16_384;

const LEVEL_LINE_PATTERN = /^\S+\s+\[(INFO|WARN|WARNING|ERROR|ERR)\](?:\s+\[([^\]]+)\])?/i;

// 1. OS home paths (Linux, macOS, Windows, and JSON/Rust-escaped C:\\Users\\...)
const HOME_PATH_RE =
  /(?:\/home\/|\/Users\/|[A-Za-z]:(?:\\\\|[\\/])[Uu]sers(?:\\\\|[\\/]))[^\s"'`<>\\/]+/g;

// 2a. IPv4-mapped private/link-local/CGNAT IPv6 (run BEFORE plain IPv4)
const PRIVATE_IPV4_CORE =
  "(?:10\\.(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)|192\\.168\\.(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)|172\\.(?:1[6-9]|2\\d|3[01])\\.(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)|169\\.254\\.(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)|100\\.(?:6[4-9]|[7-9]\\d|1[01]\\d|12[0-7])\\.(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.(?:25[0-5]|2[0-4]\\d|1?\\d?\\d))";
const IPV4_MAPPED_PRIVATE_V6_RE = new RegExp(`::ffff:${PRIVATE_IPV4_CORE}\\b`, "gi");
const PRIVATE_IPV6_RE =
  /\b(?:fe80:[0-9a-f:]+(?:%[^\s"'<>]+)?|f[cd][0-9a-f]{2}:[0-9a-f:]+)\b/gi;
const PRIVATE_IPV4_RE = new RegExp(`\\b${PRIVATE_IPV4_CORE}\\b`, "g");

// 3. Embedded URL credentials (disallowing / before @ so https://example.com/@user stays intact)
const URL_USERINFO_RE = /([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)[^/\s@]+@/g;

// 4. Query-parameter secrets
const QUERY_SECRET_RE =
  /([?&](?:token|api_key|apikey|api-key|access_token|refresh_token|id_token|client_secret|password|auth|jwt|key|secret)=)[^&\s"'<>]+/gi;

// 5a. Cookie / Set-Cookie headers (plain or JSON-quoted; full value to EOL or closing quote)
const JSON_COOKIE_HEADER_RE = /("(?:Cookie|Set-Cookie)"\s*:\s*")[^"\r\n]+/gi;
const PLAIN_COOKIE_HEADER_RE = /(\b(?:Cookie|Set-Cookie):\s*)[^\r\n]+/gi;

// 5b. Authorization / X-API-Key headers (plain or JSON-quoted)
const JSON_AUTH_HEADER_RE =
  /("(?:Authorization|X-API-Key)"\s*:\s*"(?:(?:Bearer|Basic|token)\s+)?)[^"\r\n]+/gi;
const PLAIN_AUTH_HEADER_RE =
  /(\b(?:Authorization:\s*(?:Bearer|Basic|token)\s+|X-API-Key:\s*))[^\s"';\r\n]+/gi;

// 5c. Standalone Bearer tokens & sensitive env vars (quoted or unquoted)
const BEARER_TOKEN_RE = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}(?![A-Za-z0-9._~+/=-])/g;
const ENV_SECRET_RE =
  /(\b(?:API_SERVER_KEY|FORGEJO_TOKEN|GH_TOKEN|GITHUB_TOKEN|VALDORIAN_DESK_MCP_TOKEN|VALDORIAN_TOTP_ENCRYPTION_KEY|VALDORIAN_BOOTSTRAP_TOKEN)=["']?)[^\s"';\r\n]+/g;

// 5d. JSON auth / TOTP / recovery secret fields
const JSON_AUTH_SECRET_RE =
  /("(?:access_token|refresh_token|challenge_token|secret_base32|totp_secret|otpauth_uri|invite_code|bootstrap_token|current_password|passphrase|formatted_key|recovery_key)"\s*:\s*")[^"\r\n]+/gi;
const JSON_BACKUP_CODES_RE = /("backup_codes"\s*:\s*\[)[^\]]*\]/gi;

// 6. Known token prefixes & Valdorian Sync Recovery Keys (Crockford Base32)
const KNOWN_TOKEN_RE = /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{16,})\b/g;
const SYNC_RECOVERY_KEY_RE = /\bVALD(?:[\s-][0-9A-Z]{5}){10}[\s-][0-9A-Z]{3}\b/gi;

export function sanitizeDiagnosticsText(input: string): string {
  return input
    .replace(HOME_PATH_RE, "<HOME>")
    .replace(IPV4_MAPPED_PRIVATE_V6_RE, "<PRIVATE_IP>")
    .replace(PRIVATE_IPV6_RE, "<PRIVATE_IP>")
    .replace(PRIVATE_IPV4_RE, "<PRIVATE_IP>")
    .replace(URL_USERINFO_RE, "$1<REDACTED>@")
    .replace(QUERY_SECRET_RE, "$1<REDACTED>")
    .replace(JSON_COOKIE_HEADER_RE, "$1<REDACTED>")
    .replace(PLAIN_COOKIE_HEADER_RE, "$1<REDACTED>")
    .replace(JSON_AUTH_HEADER_RE, "$1<REDACTED>")
    .replace(PLAIN_AUTH_HEADER_RE, "$1<REDACTED>")
    .replace(BEARER_TOKEN_RE, "$1<REDACTED>")
    .replace(ENV_SECRET_RE, "$1<REDACTED>")
    .replace(JSON_AUTH_SECRET_RE, "$1<REDACTED>")
    .replace(JSON_BACKUP_CODES_RE, "$1\"<REDACTED>\"]")
    .replace(KNOWN_TOKEN_RE, "<REDACTED>")
    .replace(SYNC_RECOVERY_KEY_RE, "<REDACTED>");
}

export function safeFence(text: string): string {
  let longest = 2;
  let current = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "`") {
      current += 1;
      if (current > longest) {
        longest = current;
      }
    } else {
      current = 0;
    }
  }
  return "`".repeat(longest + 1);
}

function escapeDetailsClose(text: string): string {
  return text.replace(/<\/details\s*>/gi, "<\\/details>");
}

export function parseDeskLogEntries(lines: readonly string[]): DeskLogEntry[] {
  let currentLevel: LogLevel = "INFO";
  let currentCategory = "general";
  return lines.map((line) => {
    const match = LEVEL_LINE_PATTERN.exec(line);
    if (match?.[1]) {
      const token = match[1].toUpperCase();
      if (token === "ERROR" || token === "ERR") {
        currentLevel = "ERROR";
      } else if (token === "WARN" || token === "WARNING") {
        currentLevel = "WARN";
      } else {
        currentLevel = "INFO";
      }
      const rawCategory = match[2]?.trim();
      currentCategory = rawCategory && rawCategory.length > 0 ? rawCategory : "general";
    }
    return { line, level: currentLevel, category: currentCategory };
  });
}

export function extractLogCategories(entries: readonly DeskLogEntry[]): string[] {
  const categories = new Set<string>();
  for (const entry of entries) {
    if (entry.category.trim().length > 0) {
      categories.add(entry.category);
    }
  }
  return Array.from(categories).sort((a, b) => a.localeCompare(b));
}

export type DeskLogFilterOptions = {
  category?: string;
  keyword?: string;
};

export function filterDeskLogEntries<T extends DeskLogEntry>(
  entries: readonly T[],
  filter: LogLevelFilter,
  options?: DeskLogFilterOptions,
): T[] {
  const category = options?.category && options.category !== "ALL" ? options.category : null;
  const keyword = options?.keyword ? options.keyword.trim().toLowerCase() : "";
  if (filter === "ALL" && category === null && keyword.length === 0) {
    return [...entries];
  }
  return entries.filter((entry) => {
    if (filter !== "ALL" && entry.level !== filter) {
      return false;
    }
    if (category !== null && entry.category !== category) {
      return false;
    }
    if (keyword.length > 0 && !entry.line.toLowerCase().includes(keyword)) {
      return false;
    }
    return true;
  });
}

export function formatLogsAsMarkdown(logPath: string, lines: readonly string[]): string {
  const safePath = sanitizeDiagnosticsText(logPath);
  const rawBody =
    lines.length === 0
      ? "(no log entries)"
      : lines.map((line) => sanitizeDiagnosticsText(line)).join("\n");
  const body = escapeDetailsClose(rawBody);
  const fence = safeFence(body);
  return `## Valdorian Desk Diagnostics\n\n- **Log file:** \`${safePath}\`\n- **Captured:** ${new Date().toISOString()}\n\n${fence}text\n${body}\n${fence}\n`;
}

export function formatIssueReportMarkdown(input: IssueReportInput): string {
  const cleanField = (raw: string, fallback: string): string => {
    const trimmed = sanitizeDiagnosticsText(raw).trim();
    return trimmed.length > 0 ? escapeDetailsClose(trimmed) : fallback;
  };

  const title = cleanField(input.title, "Bug Report");
  const summary = cleanField(input.summary, "(none provided)");
  const steps = cleanField(input.steps, "(none provided)");
  const expected = cleanField(input.expected, "(none provided)");
  const actual = cleanField(input.actual, "(none provided)");
  const version = cleanField(input.appVersion, "unknown");
  const rawUa =
    input.userAgent ?? (typeof navigator !== "undefined" ? navigator.userAgent : "unknown");
  const userAgent = cleanField(rawUa, "unknown");
  const safePath = sanitizeDiagnosticsText(input.logPath);

  const sanitizedLines = input.lines.map((line) => sanitizeDiagnosticsText(line));
  let trimmed = false;
  let tailLines = sanitizedLines;
  if (tailLines.length > MAX_ISSUE_LOG_LINES) {
    tailLines = tailLines.slice(tailLines.length - MAX_ISSUE_LOG_LINES);
    trimmed = true;
  }

  let logBody = tailLines.length === 0 ? "(no log entries)" : tailLines.join("\n");
  if (logBody.length > MAX_ISSUE_LOG_CHARS) {
    logBody = logBody.slice(logBody.length - MAX_ISSUE_LOG_CHARS);
    trimmed = true;
  }
  if (trimmed) {
    logBody = `...(truncated)\n${logBody}`;
  }
  logBody = escapeDetailsClose(logBody);
  const fence = safeFence(logBody);

  const healthSection: string[] = input.health
    ? [
        "",
        "## System Health",
        `- **App lock:** ${sanitizeDiagnosticsText(input.health.appLock)}`,
        `- **Sync:** ${sanitizeDiagnosticsText(input.health.sync)}`,
        `- **Desk MCP:** ${sanitizeDiagnosticsText(input.health.mcp)}`,
        `- **Hermes agents configured:** ${Math.max(0, Math.floor(input.health.hermesAgentsConfigured))}`,
        `- **Recent unread errors:** ${Math.max(0, Math.floor(input.health.recentErrors))}`,
      ]
    : [];

  return [
    `# ${title}`,
    "",
    "## Summary",
    summary,
    "",
    "## Steps to Reproduce",
    steps,
    "",
    "## Expected vs Actual",
    `- **Expected:** ${expected}`,
    `- **Actual:** ${actual}`,
    "",
    "## Environment",
    `- **App version:** ${version}`,
    `- **Runtime:** ${userAgent}`,
    `- **Log file:** \`${safePath}\``,
    `- **Captured:** ${new Date().toISOString()}`,
    ...healthSection,
    "",
    "<details>",
    "<summary>Sanitized Diagnostics</summary>",
    "",
    `${fence}text`,
    logBody,
    `${fence}`,
    "</details>",
    "",
  ].join("\n");
}
