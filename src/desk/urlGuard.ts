const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;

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
