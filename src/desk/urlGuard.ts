import {
  DEFAULT_RESEARCH_SEARCH_ENGINE,
  type ResearchSearchEngineId,
} from "./roomUiState";

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;
const MAX_RESEARCH_INPUT_CHARS = 2048;
const DANGEROUS_OR_NON_SEARCH_SCHEME_RE =
  /^(?:javascript|data|file|vbscript|blob|about|tauri|mailto|ftp|http|https):/i;

const SEARCH_ENGINE_TEMPLATES: ReadonlyMap<ResearchSearchEngineId, string> = new Map<
  ResearchSearchEngineId,
  string
>([
  ["duckduckgo", "https://duckduckgo.com/?q="],
  ["brave", "https://search.brave.com/search?q="],
  ["google", "https://www.google.com/search?q="],
  ["startpage", "https://www.startpage.com/do/search?q="],
  ["kagi", "https://kagi.com/search?q="],
  ["grokipedia", "https://grokipedia.com/search?q="],
]);

function hasRawAuthorityAt(raw: string): boolean {
  const schemeSep = raw.indexOf("://");
  if (schemeSep < 0) {
    return false;
  }
  const rest = raw.slice(schemeSep + 3);
  const slashIdx = rest.indexOf("/");
  const queryIdx = rest.indexOf("?");
  const hashIdx = rest.indexOf("#");
  let end = rest.length;
  if (slashIdx >= 0 && slashIdx < end) end = slashIdx;
  if (queryIdx >= 0 && queryIdx < end) end = queryIdx;
  if (hashIdx >= 0 && hashIdx < end) end = hashIdx;
  return rest.slice(0, end).includes("@");
}

function isBlockedIpv4(host: string): boolean {
  const parts = host.split(".");
  if (parts.length !== 4) {
    return false;
  }
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d+$/.test(part)) {
      return false;
    }
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) {
      return false;
    }
    octets.push(n);
  }
  const [a, b, c, d] = octets;
  if (a === 0) return true; // 0.0.0.0/8 unspecified
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved + 255.255.255.255 broadcast
  if (a === 255 && b === 255 && c === 255 && d === 255) return true;
  return false;
}

function isBlockedIpv6(rawHost: string): boolean {
  if (!rawHost.startsWith("[") || !rawHost.endsWith("]")) {
    return false;
  }
  const inner = rawHost.slice(1, -1).toLowerCase();
  if (inner === "::" || inner === "0:0:0:0:0:0:0:0") return true; // unspecified
  if (inner.startsWith("fe8") || inner.startsWith("fe9") || inner.startsWith("fea") || inner.startsWith("feb")) {
    return true; // fe80::/10 link-local
  }
  if (inner.startsWith("fc") || inner.startsWith("fd")) {
    return true; // fc00::/7 ULA
  }
  if (inner.startsWith("ff")) {
    return true; // ff00::/8 multicast
  }
  if (inner.startsWith("::ffff:")) {
    return true; // IPv4-mapped IPv6
  }
  return false;
}

/**
 * Validates and canonicalizes an external HTTP(S) URL.
 * Rejects control characters, raw authority `@` (embedded credentials), and non-HTTP(S) schemes.
 */
export function normalizeSafeHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHARS_RE.test(trimmed)) {
    return null;
  }
  if (hasRawAuthorityAt(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    if (parsed.username !== "" || parsed.password !== "") {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

export function isSafeHttpUrl(raw: string): boolean {
  return normalizeSafeHttpUrl(raw) !== null;
}

/**
 * Validates a Hermes gateway URL matching Rust's `validate_agent_endpoint_strict`:
 * - http: or https:, empty userinfo, explicit port `:8642`
 * - empty query & fragment, no path traversal (`..`, `\`, `%2e`, `%2f`, `%5c`)
 * - blocks trailing-dot domains, unspecified (`0.0.0.0`/`::`), link-local (`169.254.0.0/16`, `fe80::/10`),
 *   IPv6 ULA (`fc00::/7`), IPv4-mapped IPv6, multicast, and broadcast addresses.
 */
export function validateHermesGatewayUrl(raw: string): string | null {
  const canonical = normalizeSafeHttpUrl(raw);
  if (!canonical) {
    return null;
  }
  const lowerRaw = raw.toLowerCase();
  if (
    raw.includes("..") ||
    raw.includes("\\") ||
    lowerRaw.includes("%2e") ||
    lowerRaw.includes("%2f") ||
    lowerRaw.includes("%5c")
  ) {
    return null;
  }
  try {
    const parsed = new URL(canonical);
    if (parsed.port !== "8642") {
      return null;
    }
    if (parsed.search !== "" || parsed.hash !== "") {
      return null;
    }
    const host = parsed.hostname;
    if (!host || host.endsWith(".")) {
      return null;
    }
    if (isBlockedIpv4(host) || isBlockedIpv6(host)) {
      return null;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    if (
      cleanPath !== "" &&
      cleanPath !== "/v1" &&
      !/^\/p\/[A-Za-z0-9][A-Za-z0-9_-]{0,63}\/v1$/.test(cleanPath)
    ) {
      return null;
    }
    return `${parsed.protocol}//${host}:8642${cleanPath}`;
  } catch {
    return null;
  }
}

const EXPLICIT_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

function isBlockedResearchIpv4(host: string): boolean {
  const parts = host.split(".");
  if (parts.length !== 4) {
    return false;
  }
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d+$/.test(part)) {
      return false;
    }
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) {
      return false;
    }
    octets.push(n);
  }
  const [a, b, c, d] = octets;
  if (a === 0 || a === 127) return true; // 0.0.0.0/8 unspecified, 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
  if (a >= 224) return true; // multicast, reserved, broadcast
  if (a === 255 && b === 255 && c === 255 && d === 255) return true;
  return false;
}

function isBlockedResearchIpv6(rawHost: string): boolean {
  if (!rawHost.startsWith("[") || !rawHost.endsWith("]")) {
    return false;
  }
  const inner = rawHost.slice(1, -1).toLowerCase();
  if (
    inner === "::" ||
    inner === "::1" ||
    inner === "0:0:0:0:0:0:0:0" ||
    inner === "0:0:0:0:0:0:0:1"
  ) {
    return true;
  }
  if (
    inner.startsWith("fe8") ||
    inner.startsWith("fe9") ||
    inner.startsWith("fea") ||
    inner.startsWith("feb")
  ) {
    return true; // fe80::/10 link-local
  }
  if (inner.startsWith("ff")) {
    return true; // ff00::/8 multicast
  }
  if (inner.startsWith("::ffff:")) {
    return true; // IPv4-mapped IPv6
  }
  return false;
}

/**
 * Validates a Lyceum Research Browser URL matching Rust `validate_research_url`:
 * - http:// or https:// only, no control chars, no embedded credentials
 * - blocks localhost / *.localhost / trailing-dot localhost., IPv4/IPv6 loopback,
 *   unspecified, link-local/metadata, multicast, broadcast, and IPv4-mapped IPv6.
 */
export function validateResearchUrl(raw: string): string | null {
  const canonical = normalizeSafeHttpUrl(raw);
  if (!canonical) {
    return null;
  }
  try {
    const parsed = new URL(canonical);
    const rawHost = parsed.hostname.toLowerCase();
    const trimmedHost = rawHost.replace(/\.+$/, "");
    if (!trimmedHost || trimmedHost === "localhost" || trimmedHost.endsWith(".localhost")) {
      return null;
    }
    if (isBlockedResearchIpv4(trimmedHost) || isBlockedResearchIpv6(rawHost)) {
      return null;
    }
    return canonical;
  } catch {
    return null;
  }
}

function isBlockedPublicIpv4(host: string): boolean {
  const parts = host.split(".");
  if (parts.length !== 4) {
    return false;
  }
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d+$/.test(part)) {
      return false;
    }
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) {
      return false;
    }
    octets.push(n);
  }
  const [a, b, c, d] = octets;
  if (a === 0 || a === 10 || a === 127) return true; // unspecified, RFC 1918, loopback
  if (a === 100 && b >= 64 && b <= 127) return true; // RFC 6598 CGNAT
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC 1918
  if (a === 192 && b === 0 && c === 0) return true; // IETF protocol assignments
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // RFC 1918
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast, reserved, broadcast
  if (a === 255 && b === 255 && c === 255 && d === 255) return true;
  return false;
}

function isBlockedPublicIpv6(rawHost: string): boolean {
  if (!rawHost.startsWith("[") || !rawHost.endsWith("]")) {
    return false;
  }
  const inner = rawHost.slice(1, -1).toLowerCase();
  if (
    inner === "::" ||
    inner === "::1" ||
    inner === "0:0:0:0:0:0:0:0" ||
    inner === "0:0:0:0:0:0:0:1"
  ) {
    return true;
  }
  if (
    inner.startsWith("fe8") ||
    inner.startsWith("fe9") ||
    inner.startsWith("fea") ||
    inner.startsWith("feb") ||
    inner.startsWith("fec") ||
    inner.startsWith("fed") ||
    inner.startsWith("fee") ||
    inner.startsWith("fef") ||
    inner.startsWith("fc") ||
    inner.startsWith("fd") ||
    inner.startsWith("ff") ||
    inner.startsWith("::ffff:") ||
    inner.startsWith("64:ff9b:") ||
    inner.startsWith("2002:") ||
    inner.startsWith("2001:0:") ||
    inner.startsWith("2001:0000:") ||
    inner.startsWith("2001:db8:") ||
    inner.startsWith("2001:0db8:") ||
    inner.startsWith("100:")
  ) {
    return true;
  }
  return /^::(?:[0-9]{1,3}\.|[0-9a-f]{1,4}(?::[0-9a-f]{1,4})?$)/.test(inner); // deprecated IPv4-compatible IPv6 (dotted or hex)
}

/**
 * Strict public-only HTTP(S) URL validator for Browser v2 pinned tabs and custom search engines.
 * Blocks RFC 1918, RFC 6598 CGNAT, IPv6 ULA, NAT64, 6to4, Teredo, discard, loopback, link-local,
 * multicast, broadcast, and local hostnames while leaving `validateResearchUrl` untouched.
 */
export function validatePublicResearchUrl(raw: string): string | null {
  const canonical = validateResearchUrl(raw);
  if (!canonical || canonical.length > MAX_RESEARCH_INPUT_CHARS) {
    return null;
  }
  try {
    const parsed = new URL(canonical);
    const rawHost = parsed.hostname.toLowerCase();
    const trimmedHost = rawHost.replace(/\.+$/, "");
    if (
      !trimmedHost ||
      trimmedHost === "local" ||
      trimmedHost.endsWith(".local") ||
      trimmedHost.endsWith(".internal") ||
      trimmedHost.endsWith(".home.arpa")
    ) {
      return null;
    }
    if (isBlockedPublicIpv4(trimmedHost) || isBlockedPublicIpv6(rawHost)) {
      return null;
    }
    return canonical;
  } catch {
    return null;
  }
}

/**
 * Normalizes user input from the Research Browser URL bar:
 * - Rejects non-http(s) explicit schemes (e.g. javascript:, file:, data:) BEFORE prefixing.
 * - Bare domains without a scheme get `https://` prepended, then validated via `validateResearchUrl`.
 */
export function normalizeResearchInputUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHARS_RE.test(trimmed)) {
    return null;
  }
  if (trimmed.includes("://") || EXPLICIT_SCHEME_RE.test(trimmed)) {
    return validateResearchUrl(trimmed);
  }
  return validateResearchUrl(`https://${trimmed}`);
}

function looksLikeHostnameInput(trimmed: string): boolean {
  if (/\s/.test(trimmed)) {
    return false;
  }
  const slashIdx = trimmed.indexOf("/");
  const queryIdx = trimmed.indexOf("?");
  const hashIdx = trimmed.indexOf("#");
  let end = trimmed.length;
  if (slashIdx >= 0 && slashIdx < end) end = slashIdx;
  if (queryIdx >= 0 && queryIdx < end) end = queryIdx;
  if (hashIdx >= 0 && hashIdx < end) end = hashIdx;
  const authority = trimmed.slice(0, end);
  const hostOnly = authority.replace(/:\d+$/, "");
  if (!hostOnly.includes(".") || hostOnly.startsWith(".") || hostOnly.endsWith(".")) {
    return false;
  }
  const labels = hostOnly.split(".");
  return labels.length >= 2 && labels.every((label) => /^[a-zA-Z0-9-]+$/.test(label));
}

/**
 * Resolves a Research Browser address-bar submission as either a validated public URL
 * or a search query encoded into the selected search engine template.
 */
export function resolveResearchInput(
  raw: string,
  engine: ResearchSearchEngineId = DEFAULT_RESEARCH_SEARCH_ENGINE,
  customEngines?: readonly { id: string; template: string }[],
): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_RESEARCH_INPUT_CHARS || CONTROL_CHARS_RE.test(trimmed)) {
    return null;
  }
  if (
    trimmed.includes("://") ||
    DANGEROUS_OR_NON_SEARCH_SCHEME_RE.test(trimmed) ||
    (!/\s/.test(trimmed) && !trimmed.includes("::") && EXPLICIT_SCHEME_RE.test(trimmed))
  ) {
    return validateResearchUrl(trimmed);
  }
  if (looksLikeHostnameInput(trimmed)) {
    return validateResearchUrl(`https://${trimmed}`);
  }
  if (engine.startsWith("custom:") && customEngines) {
    const match = customEngines.find((entry) => entry.id === engine);
    if (match && match.template.includes("{query}")) {
      const expanded = match.template.replace("{query}", encodeURIComponent(trimmed));
      return validatePublicResearchUrl(expanded);
    }
  }
  const template =
    SEARCH_ENGINE_TEMPLATES.get(engine) ??
    SEARCH_ENGINE_TEMPLATES.get(DEFAULT_RESEARCH_SEARCH_ENGINE) ??
    "https://duckduckgo.com/?q=";
  return validateResearchUrl(`${template}${encodeURIComponent(trimmed)}`);
}
