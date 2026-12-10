import type { AgentSummary, HermesGatewayProbe } from "../desk/types";

export type HomelabHost = {
  id: string;
  label: string;
  hostUrl: string;
  envPath: string;
  builtin?: boolean;
};

export const HOMELAB_HOSTS_KEY = "desk-homelab-hosts";

export const DEFAULT_HOMELAB_HOSTS: readonly HomelabHost[] = [
  {
    id: "local",
    label: "Local Gateway",
    hostUrl: "http://127.0.0.1:8642",
    envPath: "",
    builtin: true,
  },
];

export type GatewayDiscoveryItem = {
  kind: "profile" | "model";
  key: string;
  label: string;
  endpoint: string;
  model: string;
  profile: string;
  envPath: string;
};

export type ProbeErrorInfo = {
  kind: "auth" | "timeout" | "unreachable";
  summary: string;
  hint: string;
};

function parseOriginKey(raw: string | null | undefined): string | null {
  if (!raw || raw.trim().length === 0) {
    return null;
  }
  try {
    const parsed = new URL(raw.trim());
    const port =
      parsed.port ||
      (parsed.protocol === "https:" ? "443" : parsed.protocol === "http:" ? "80" : "");
    return `${parsed.protocol.toLowerCase()}//${parsed.hostname.toLowerCase()}:${port}`;
  } catch {
    return null;
  }
}

export function sameGatewayOrigin(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const oa = parseOriginKey(a);
  const ob = parseOriginKey(b);
  return oa !== null && oa === ob;
}

function normalizeEndpointPath(raw: string | null | undefined): string {
  return (raw ?? "").trim().replace(/\/+$/, "").toLowerCase();
}

export type AgentHealthStatus = "online" | "auth" | "offline" | "unknown";

const PROFILE_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export function isValidProfileSlug(raw: string): boolean {
  return PROFILE_SLUG_RE.test(raw.trim());
}

export function deriveAgentStatus(
  agent: Pick<AgentSummary, "endpoint">,
  hosts: readonly HomelabHost[],
  probes: Readonly<Record<string, HermesGatewayProbe>>,
): AgentHealthStatus {
  const host = hosts.find((candidate) => sameGatewayOrigin(agent.endpoint, candidate.hostUrl));
  if (!host) {
    return "unknown";
  }
  const probe = probes[host.id];
  if (!probe) {
    return "unknown";
  }
  if (probe.ok) {
    return "online";
  }
  return classifyProbeError(probe).kind === "auth" ? "auth" : "offline";
}

export function partitionGatewayDiscoveries(
  host: HomelabHost,
  probe: HermesGatewayProbe,
  agents: readonly AgentSummary[],
): {
  defaultCandidate: GatewayDiscoveryItem | null;
  verifiedNotInDesk: GatewayDiscoveryItem[];
  suggestedLocalSlugs: string[];
  alreadyInDesk: AgentSummary[];
} {
  const alreadyInDesk = agents.filter((agent) => sameGatewayOrigin(agent.endpoint, host.hostUrl));
  if (!probe.ok) {
    return {
      defaultCandidate: null,
      verifiedNotInDesk: [],
      suggestedLocalSlugs: [],
      alreadyInDesk,
    };
  }

  const hostEnv = host.envPath.trim();
  const rootEndpoint = buildAgentEndpoint(host.hostUrl, "");
  const normRoot = normalizeEndpointPath(rootEndpoint);
  const hasDefault = alreadyInDesk.some(
    (agent) =>
      normalizeEndpointPath(agent.endpoint) === normRoot &&
      (agent.profile?.trim() ?? "").length === 0,
  );
  const defaultModel = probe.models[0] ?? "";
  const defaultCandidate: GatewayDiscoveryItem | null = hasDefault
    ? null
    : {
        kind: "model",
        key: `default:${normRoot}`,
        label: defaultModel || "default",
        endpoint: rootEndpoint,
        model: defaultModel,
        profile: "",
        envPath: hostEnv,
      };

  const verifiedNotInDesk: GatewayDiscoveryItem[] = [];
  const verifiedSlugs = new Set<string>();
  for (const vp of probe.verified_profiles) {
    const slug = vp.slug.trim();
    if (!isValidProfileSlug(slug) || slug.toLowerCase() === "default") {
      continue;
    }
    const normSlug = slug.toLowerCase();
    verifiedSlugs.add(normSlug);
    const endpoint = buildAgentEndpoint(host.hostUrl, slug);
    const normEndpoint = normalizeEndpointPath(endpoint);
    const exists = alreadyInDesk.some(
      (agent) =>
        normalizeEndpointPath(agent.endpoint) === normEndpoint &&
        (agent.profile?.trim().toLowerCase() ?? "") === normSlug,
    );
    if (!exists) {
      verifiedNotInDesk.push({
        kind: "profile",
        key: `verified:${normSlug}`,
        label: slug,
        endpoint,
        model: vp.model.trim() || slug,
        profile: slug,
        envPath: hostEnv,
      });
    }
  }

  const suggestedLocalSlugs: string[] = [];
  for (const rawProfile of probe.profiles) {
    const prof = rawProfile.trim();
    if (!isValidProfileSlug(prof) || prof.toLowerCase() === "default") {
      continue;
    }
    const normProfile = prof.toLowerCase();
    if (verifiedSlugs.has(normProfile)) {
      continue;
    }
    const endpoint = buildAgentEndpoint(host.hostUrl, prof);
    const normEndpoint = normalizeEndpointPath(endpoint);
    const exists = alreadyInDesk.some(
      (agent) =>
        normalizeEndpointPath(agent.endpoint) === normEndpoint &&
        (agent.profile?.trim().toLowerCase() ?? "") === normProfile,
    );
    if (!exists) {
      suggestedLocalSlugs.push(prof);
    }
  }

  return {
    defaultCandidate,
    verifiedNotInDesk,
    suggestedLocalSlugs,
    alreadyInDesk,
  };
}

export function classifyProbeError(probe: HermesGatewayProbe): ProbeErrorInfo {
  const raw = (probe.error ?? "").trim();
  const lower = raw.toLowerCase();
  if (
    lower.includes("http 401") ||
    lower.includes("http 403") ||
    lower.includes("api_server_key") ||
    lower.includes(".env") ||
    lower.includes("env file")
  ) {
    return {
      kind: "auth",
      summary: raw || "Authentication required",
      hint: "Paste the API_SERVER_KEY from that gateway's ~/.hermes/.env file below and click Save Key & Re-probe.",
    };
  }
  if (lower.includes("timed out") || lower.includes("timeout")) {
    return {
      kind: "timeout",
      summary: raw || "Timed out",
      hint: "Check that the host is awake, port 8642 is open, and NetBird is connected.",
    };
  }
  return {
    kind: "unreachable",
    summary: raw || "Unreachable",
    hint: "Verify the gateway URL, port :8642, and that Hermes is running on that host.",
  };
}

function isHomelabHost(value: unknown): value is HomelabHost {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const id = "id" in value ? value.id : undefined;
  const label = "label" in value ? value.label : undefined;
  const hostUrl = "hostUrl" in value ? value.hostUrl : undefined;
  const envPath = "envPath" in value ? value.envPath : undefined;
  return (
    typeof id === "string" &&
    id.trim().length > 0 &&
    typeof label === "string" &&
    label.trim().length > 0 &&
    typeof hostUrl === "string" &&
    hostUrl.trim().length > 0 &&
    typeof envPath === "string"
  );
}

export function readHomelabHosts(storage: Pick<Storage, "getItem">): HomelabHost[] {
  try {
    const raw = storage.getItem(HOMELAB_HOSTS_KEY);
    if (!raw) {
      return DEFAULT_HOMELAB_HOSTS.map((host) => ({ ...host }));
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return DEFAULT_HOMELAB_HOSTS.map((host) => ({ ...host }));
    }
    const valid = parsed.filter(isHomelabHost);
    if (valid.length === 0) {
      return DEFAULT_HOMELAB_HOSTS.map((host) => ({ ...host }));
    }
    return valid;
  } catch {
    return DEFAULT_HOMELAB_HOSTS.map((host) => ({ ...host }));
  }
}

export function writeHomelabHosts(
  storage: Pick<Storage, "setItem">,
  hosts: readonly HomelabHost[],
): void {
  storage.setItem(HOMELAB_HOSTS_KEY, JSON.stringify(hosts));
}

export function normalizeHostBase(raw: string): string {
  return raw
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/v1$/i, "");
}

export function parseProfileSlugs(raw: string, maxCount = 24): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const token of raw.split(/[\s,;]+/)) {
    const cleaned = token
      .trim()
      .replace(/^\/+/, "")
      .replace(/^p\//i, "")
      .replace(/\/v1(\/models)?$/i, "")
      .replace(/\/+$/, "");
    if (cleaned.length === 0) {
      continue;
    }
    const key = cleaned.toLowerCase();
    if (key === "default" || seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(cleaned);
    if (result.length >= maxCount) {
      break;
    }
  }
  return result;
}

export function buildAgentEndpoint(hostUrl: string, profile: string): string {
  const base = normalizeHostBase(hostUrl);
  if (base.length === 0) {
    return "";
  }
  const cleanProfile = profile.trim().replace(/^\/+|\/+$/g, "");
  if (cleanProfile.length === 0) {
    return `${base}/v1`;
  }
  return `${base}/p/${encodeURIComponent(cleanProfile)}/v1`;
}

export function inferHostLabel(
  endpoint: string | null,
  hosts: readonly HomelabHost[],
): string {
  if (!endpoint || endpoint.trim().length === 0) {
    return "Unconfigured";
  }
  const normalized = endpoint.trim().toLowerCase();
  for (const host of hosts) {
    if (sameGatewayOrigin(endpoint, host.hostUrl)) {
      return host.label;
    }
  }
  if (normalized.includes("127.0.0.1") || normalized.includes("localhost")) {
    return "Local";
  }
  try {
    return new URL(endpoint).hostname;
  } catch {
    return "Custom";
  }
}

const SIMPLE_MENTION_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export function formatMentionToken(name: string): string {
  const clean = name.trim();
  if (SIMPLE_MENTION_NAME.test(clean)) {
    return `@${clean}`;
  }
  return `@"${clean.replace(/"/g, "")}"`;
}

export type MentionQuery = {
  start: number;
  end: number;
  query: string;
};

/** Detect an active `@query` at `cursorPos` outside fenced code blocks and email addresses. */
export function findMentionQuery(draft: string, cursorPos: number): MentionQuery | null {
  const clamped = Math.max(0, Math.min(cursorPos, draft.length));
  const prefix = draft.slice(0, clamped);
  // Skip when inside an unclosed ``` code fence
  let fenceCount = 0;
  let searchIdx = 0;
  while (true) {
    const found = prefix.indexOf("```", searchIdx);
    if (found < 0) {
      break;
    }
    fenceCount += 1;
    searchIdx = found + 3;
  }
  if (fenceCount % 2 === 1) {
    return null;
  }

  let atIdx = clamped - 1;
  while (atIdx >= 0) {
    const ch = prefix[atIdx];
    if (ch === "@") {
      break;
    }
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      return null;
    }
    atIdx -= 1;
  }
  if (atIdx < 0 || prefix[atIdx] !== "@") {
    return null;
  }
  if (atIdx > 0) {
    const before = prefix[atIdx - 1];
    if (before !== " " && before !== "\t" && before !== "\n" && before !== "(") {
      return null;
    }
  }
  return {
    start: atIdx,
    end: clamped,
    query: prefix.slice(atIdx + 1),
  };
}

export type CalloutKind = "NOTE" | "TIP" | "IMPORTANT" | "WARNING" | "CAUTION";

export type MessageBlock =
  | { kind: "heading"; level: 1 | 2 | 3; text: string }
  | { kind: "code"; lang: string; text: string }
  | { kind: "table"; headers: string[]; rows: string[][] }
  | { kind: "callout"; callout: CalloutKind; text: string }
  | { kind: "blockquote"; text: string }
  | { kind: "olist"; items: string[] }
  | { kind: "list"; items: string[] }
  | { kind: "hr" }
  | { kind: "paragraph"; text: string };

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) {
    return false;
  }
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));
}

/** Linear-time, pure-data Markdown block scanner safe for live streaming (handles unclosed fences, tables, headings, quotes, lists). */
export function parseMessageBlocks(content: string): MessageBlock[] {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: MessageBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trimStart();

    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const nextLine = lines[i] ?? "";
        if (nextLine.trimStart().startsWith("```")) {
          i += 1;
          break;
        }
        codeLines.push(nextLine);
        i += 1;
      }
      blocks.push({ kind: "code", lang, text: codeLines.join("\n") });
      continue;
    }

    if (trimmed.length === 0) {
      i += 1;
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed.trim())) {
      blocks.push({ kind: "hr" });
      i += 1;
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch?.[1] && headingMatch[2]) {
      const len = headingMatch[1].length;
      const level: 1 | 2 | 3 = len === 1 ? 1 : len === 2 ? 2 : 3;
      blocks.push({ kind: "heading", level, text: headingMatch[2].trim() });
      i += 1;
      continue;
    }

    // Markdown table: header row + separator row
    if (trimmed.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? "")) {
      const headers = splitTableRow(trimmed);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length) {
        const rowLine = (lines[i] ?? "").trim();
        if (rowLine.length === 0 || !rowLine.includes("|")) {
          break;
        }
        rows.push(splitTableRow(rowLine));
        i += 1;
      }
      blocks.push({ kind: "table", headers, rows });
      continue;
    }

    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const qLine = (lines[i] ?? "").trimStart();
        if (!qLine.startsWith(">")) {
          break;
        }
        quoteLines.push(qLine.replace(/^>\s?/, ""));
        i += 1;
      }
      const firstLine = (quoteLines[0] ?? "").trim();
      const calloutMatch = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i.exec(firstLine);
      if (calloutMatch?.[1]) {
        const rawKind = calloutMatch[1].toUpperCase();
        const callout: CalloutKind =
          rawKind === "TIP"
            ? "TIP"
            : rawKind === "IMPORTANT"
              ? "IMPORTANT"
              : rawKind === "WARNING"
                ? "WARNING"
                : rawKind === "CAUTION"
                  ? "CAUTION"
                  : "NOTE";
        const restLines: string[] = [];
        if (calloutMatch[2] && calloutMatch[2].trim().length > 0) {
          restLines.push(calloutMatch[2].trim());
        }
        restLines.push(...quoteLines.slice(1));
        blocks.push({ kind: "callout", callout, text: restLines.join("\n").trim() });
      } else {
        blocks.push({ kind: "blockquote", text: quoteLines.join("\n") });
      }
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const itemLine = (lines[i] ?? "").trimStart();
        if (!/^\d+\.\s+/.test(itemLine)) {
          break;
        }
        items.push(itemLine.replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push({ kind: "olist", items });
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const itemLine = (lines[i] ?? "").trimStart();
        if (!/^[-*]\s+/.test(itemLine)) {
          break;
        }
        items.push(itemLine.replace(/^[-*]\s+/, ""));
        i += 1;
      }
      blocks.push({ kind: "list", items });
      continue;
    }

    const paraLines: string[] = [];
    while (i < lines.length) {
      const nextLine = lines[i] ?? "";
      const nextTrimmed = nextLine.trimStart();
      if (
        nextTrimmed.length === 0 ||
        nextTrimmed.startsWith("```") ||
        nextTrimmed.startsWith(">") ||
        /^#{1,3}\s+/.test(nextTrimmed) ||
        /^[-*]\s+/.test(nextTrimmed) ||
        /^\d+\.\s+/.test(nextTrimmed) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(nextTrimmed.trim()) ||
        (nextTrimmed.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? ""))
      ) {
        break;
      }
      paraLines.push(nextLine);
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ kind: "paragraph", text: paraLines.join("\n") });
    }
  }

  return blocks;
}

export function inferAgentCapabilities(
  agent: Pick<AgentSummary, "name" | "role" | "profile" | "endpoint">,
): string[] {
  const haystack = `${agent.name} ${agent.role} ${agent.profile ?? ""}`.toLowerCase();
  const badges: string[] = [];
  if (haystack.includes("diablo") || haystack.includes("calendar") || haystack.includes("caldav")) {
    badges.push("CalDAV", "Calendar");
  }
  if (haystack.includes("gabiru") || haystack.includes("code") || haystack.includes("arch")) {
    badges.push("Code", "MCP");
  }
  if (haystack.includes("hakuro") || haystack.includes("writ") || haystack.includes("doc") || haystack.includes("markdown")) {
    badges.push("Docs", "Markdown");
  }
  if (haystack.includes("frey") || haystack.includes("research") || haystack.includes("ops")) {
    badges.push("Research", "Homelab");
  }
  if (badges.length === 0) {
    badges.push("Agent", "MCP");
  }
  return Array.from(new Set(badges));
}

export function buildHandoffBrief(
  sourceAgentName: string,
  messages: ReadonlyArray<{ role: string; content: string }>,
): string {
  const recent = messages.slice(-6);
  if (recent.length === 0) {
    return `Handoff from ${sourceAgentName}: Please pick up this thread.`;
  }
  const transcript = recent
    .map((line) => {
      const who = line.role === "user" ? "User" : sourceAgentName;
      const compact = line.content.trim().slice(0, 400);
      return `- **${who}:** ${compact}${line.content.trim().length > 400 ? "…" : ""}`;
    })
    .join("\n");
  return `Handoff from ${sourceAgentName} (recent context):\n${transcript}\n\nPlease pick up from here and suggest the next step.`;
}

export function defaultCardTitleFromReply(content: string): string {
  const firstLine =
    content
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((line) => line.replace(/^[#*\->\s`]+/, "").trim())
      .find((line) => line.length > 0) ?? "Hermes note";
  if (firstLine.length <= 80) {
    return firstLine;
  }
  return `${firstLine.slice(0, 77).trimEnd()}…`;
}
