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

export function formatHostPort(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname;
  } catch {
    return rawUrl;
  }
}

export const UNMATCHED_GATEWAY_KEY = "__unmatched__";

export type GatewayAgentGroup<T> = {
  key: string;
  label: string;
  host: HomelabHost | null;
  hostSubtitle: string | null;
  agents: T[];
};

export function groupAgentsByGateway<T extends { endpoint?: string | null }>(
  agents: readonly T[],
  hosts: readonly HomelabHost[],
): GatewayAgentGroup<T>[] {
  const byHost = new Map<string, T[]>();
  for (const host of hosts) {
    byHost.set(host.id, []);
  }
  const unmatched: T[] = [];
  for (const agent of agents) {
    const matched = hosts.find((host) => sameGatewayOrigin(agent.endpoint, host.hostUrl));
    if (matched) {
      byHost.get(matched.id)?.push(agent);
    } else {
      unmatched.push(agent);
    }
  }
  const groups: GatewayAgentGroup<T>[] = [];
  for (const host of hosts) {
    const list = byHost.get(host.id) ?? [];
    if (list.length === 0) {
      continue;
    }
    groups.push({
      key: parseOriginKey(host.hostUrl) ?? host.id,
      label: host.label,
      host,
      hostSubtitle: formatHostPort(host.hostUrl),
      agents: list,
    });
  }
  if (unmatched.length > 0) {
    groups.push({
      key: UNMATCHED_GATEWAY_KEY,
      label: "Other / Unmatched",
      host: null,
      hostSubtitle: null,
      agents: unmatched,
    });
  }
  return groups;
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

export type ParsedProfileSlugs = {
  slugs: string[];
  ignoredCount: number;
};

const FENCED_BLOCK_RE = /```(?:[a-zA-Z0-9_-]+[ \t]*\r?\n)?([\s\S]*?)```/g;
const FULL_PROFILE_URL_RE = /^https?:\/\/[^/\s]+\/p\/([^/\s]+)(?:\/v1(?:\/models)?)?\/?$/i;
const DUPLICATE_AGENT_ERR_RE = /^DUPLICATE_AGENT:(\d+):([\s\S]*)$/;

export function parseProfileSlugsDetailed(raw: string, maxCount = 24): ParsedProfileSlugs {
  const fencedParts: string[] = [];
  for (const match of raw.matchAll(FENCED_BLOCK_RE)) {
    const body = match[1];
    if (body !== undefined) {
      fencedParts.push(body);
    }
  }
  const source = fencedParts.length > 0 ? fencedParts.join("\n") : raw;

  const seen = new Set<string>();
  const slugs: string[] = [];
  let ignoredCount = 0;

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine
      .trim()
      .replace(/^(?:[-*•]\s+|\d+[.)]\s+)/, "")
      .replace(/^(?:slugs|profiles)\s*:\s*/i, "");
    if (line.length === 0) {
      continue;
    }

    for (const rawToken of line.split(/[\s,;\[\]]+/)) {
      const unwrapped = rawToken
        .trim()
        .replace(/^[`'"(]+/, "")
        .replace(/[`'")]+$/, "")
        .replace(/^slugs:/i, "");
      if (unwrapped.length === 0) {
        continue;
      }

      let candidate = unwrapped;
      const urlMatch = FULL_PROFILE_URL_RE.exec(unwrapped);
      if (urlMatch && urlMatch[1]) {
        try {
          candidate = decodeURIComponent(urlMatch[1]);
        } catch {
          candidate = urlMatch[1];
        }
      } else if (/^https?:\/\//i.test(unwrapped)) {
        ignoredCount += 1;
        continue;
      } else {
        candidate = unwrapped
          .replace(/^\/+/, "")
          .replace(/^p\//i, "")
          .replace(/\/v1(\/models)?$/i, "")
          .replace(/\/+$/, "");
      }

      if (candidate.length === 0) {
        continue;
      }

      const key = candidate.toLowerCase();
      if (key === "default" || !isValidProfileSlug(candidate)) {
        ignoredCount += 1;
        continue;
      }
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      if (slugs.length < maxCount) {
        slugs.push(candidate);
      }
    }
  }

  return { slugs, ignoredCount };
}

export function parseProfileSlugs(raw: string, maxCount = 24): string[] {
  return parseProfileSlugsDetailed(raw, maxCount).slugs;
}

export function parseDuplicateAgentError(err: unknown): { id: number; name: string } | null {
  const raw =
    typeof err === "string"
      ? err
      : err instanceof Error
        ? err.message
        : String(err);
  const match = DUPLICATE_AGENT_ERR_RE.exec(raw.trim());
  if (!match || !match[1]) {
    return null;
  }
  const id = Number(match[1]);
  if (!Number.isSafeInteger(id) || id <= 0) {
    return null;
  }
  return {
    id,
    name: (match[2] ?? "").trim(),
  };
}

export function buildProfileStampHandoff(slug: string): string {
  const clean = slug.trim();
  if (!isValidProfileSlug(clean)) {
    throw new Error("Invalid profile slug.");
  }
  return [
    `Stamp the gateway API_SERVER_KEY into the "${clean}" Hermes profile on that host (never print or echo the key in chat):`,
    "",
    `1. Copy the API_SERVER_KEY line from ~/.hermes/.env into ~/.hermes/profiles/${clean}/.env (create the profile directory if needed).`,
    `2. Restrict permissions on ~/.hermes/profiles/${clean}/.env to mode 0600 (chmod 600 ~/.hermes/profiles/${clean}/.env).`,
    `3. Confirm once stamped (and reload the Hermes gateway if required) without printing any secret, then click Retry in Valdorian Desk.`,
  ].join("\n");
}

export function computeSwappedAgentOrder(
  allAgents: readonly AgentSummary[],
  groupAgents: readonly AgentSummary[],
  indexInGroup: number,
  direction: "up" | "down",
): number[] | null {
  const targetIndexInGroup = direction === "up" ? indexInGroup - 1 : indexInGroup + 1;
  if (
    indexInGroup < 0 ||
    indexInGroup >= groupAgents.length ||
    targetIndexInGroup < 0 ||
    targetIndexInGroup >= groupAgents.length
  ) {
    return null;
  }
  const first = groupAgents[indexInGroup];
  const second = groupAgents[targetIndexInGroup];
  if (!first || !second) {
    return null;
  }
  const idxA = allAgents.findIndex((agent) => agent.id === first.id);
  const idxB = allAgents.findIndex((agent) => agent.id === second.id);
  if (idxA < 0 || idxB < 0 || idxA === idxB) {
    return null;
  }
  const orderedIds = allAgents.map((agent) => agent.id);
  const tmp = orderedIds[idxA];
  orderedIds[idxA] = orderedIds[idxB];
  orderedIds[idxB] = tmp;
  return orderedIds;
}

export function reorderHomelabHosts(
  hosts: readonly HomelabHost[],
  index: number,
  direction: "up" | "down",
): HomelabHost[] {
  const target = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || index >= hosts.length || target < 0 || target >= hosts.length) {
    return [...hosts];
  }
  const next = [...hosts];
  const current = next[index];
  const swapWith = next[target];
  if (!current || !swapWith) {
    return [...hosts];
  }
  next[index] = swapWith;
  next[target] = current;
  return next;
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
