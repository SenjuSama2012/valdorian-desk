import {
  normalizeHostBase,
  readHomelabHosts,
  sameGatewayOrigin,
  writeHomelabHosts,
  type HomelabHost,
} from "./conclave/homelabModel";
import type { DeskClient } from "./desk/client";
import type { AgentSummary, DeskSettings, HermesGatewayProbe } from "./desk/types";
import { normalizeSafeHttpUrl, validateHermesGatewayUrl } from "./desk/urlGuard";
import { sanitizeDiagnosticsText } from "./diagnosticsFormat";

export type McpSettingsClient = Pick<DeskClient, "setDeskSettings" | "rebindMcpListener">;

export function parseMcpPort(text: string): number | null {
  const trimmed = text.trim();
  if (!/^[0-9]+$/.test(trimmed)) {
    return null;
  }
  const port = Number(trimmed);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return null;
  }
  return port;
}

export async function saveMcpSettings(
  client: McpSettingsClient,
  portText: string,
  bindText: string,
): Promise<DeskSettings> {
  const mcpPort = parseMcpPort(portText);
  if (mcpPort === null) {
    throw new Error("MCP port must be from 1 to 65535.");
  }
  const trimmed = bindText.trim();
  const netbirdBindIp = trimmed.length === 0 ? null : trimmed;
  const saved = await client.setDeskSettings(mcpPort, netbirdBindIp);
  await client.rebindMcpListener();
  return saved;
}

export function mcpSettingsFailure(err: unknown): string {
  if (typeof err === "string" && err.trim().length > 0) {
    return sanitizeDiagnosticsText(err);
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return sanitizeDiagnosticsText(err.message);
  }
  return "The MCP listener could not be saved.";
}

export function formatPairingCode(code: string): string {
  const digits = code.replace(/\D/g, "");
  return digits.length === 6 ? `${digits.slice(0, 3)}-${digits.slice(3)}` : code;
}

export function buildQuickConnectPrompt(mcpUrl: string, code: string): string {
  const pairUrl = mcpUrl.replace(/\/mcp\/?$/, "/mcp/pair");
  return [
    `Pair this Hermes host with Valdorian Desk MCP using one-time Quick Connect code ${code} (valid 5 minutes, single-use):`,
    "",
    `1. POST ${pairUrl} with JSON {"code":"${code}"} to receive {"token":"...","mcp_url":"${mcpUrl}"}.`,
    `2. Save VALDORIAN_DESK_MCP_TOKEN=<token> in ~/.hermes/.env (chmod 600) — never print or echo the token in chat.`,
    `3. Add mcp_servers.valdorian-desk pointing to ${mcpUrl} with Authorization: Bearer \${VALDORIAN_DESK_MCP_TOKEN} in ~/.hermes/config.yaml.`,
    `4. Confirm once saved without printing any secret.`,
  ].join("\n");
}

export function isValidRemoteBindIpv4(raw: string): boolean {
  if (raw !== raw.trim() || /[\s\r\n]/.test(raw)) {
    return false;
  }
  const parts = raw.split(".");
  if (parts.length !== 4) {
    return false;
  }
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^[0-9]{1,3}$/.test(part) || (part.length > 1 && part.startsWith("0"))) {
      return false;
    }
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) {
      return false;
    }
    octets.push(n);
  }
  const [a, b] = octets;
  if (a === undefined || b === undefined) return false;
  if (a === 0 || a === 127) return false; // unspecified / loopback
  if (a === 169 && b === 254) return false; // link-local
  if (a >= 224) return false; // multicast / broadcast
  return true;
}

export type LocalHermesConnectResult =
  | { ok: true; message: string }
  | { ok: false; error: string };

export async function connectLocalHermesMcpWorkflow(params: {
  desk: Pick<DeskClient, "connectLocalHermesMcp">;
  port: number;
}): Promise<LocalHermesConnectResult> {
  if (!Number.isInteger(params.port) || params.port < 1 || params.port > 65535) {
    return { ok: false, error: "MCP port must be from 1 to 65535." };
  }
  try {
    const message = await params.desk.connectLocalHermesMcp(params.port);
    return { ok: true, message };
  } catch (err: unknown) {
    return { ok: false, error: mcpSettingsFailure(err) };
  }
}

export type ConfigureRemoteGatewayResult =
  | {
      ok: true;
      probe: HermesGatewayProbe;
      host: HomelabHost;
      envPath: string | null;
      agent: AgentSummary | null;
    }
  | {
      ok: false;
      probe: HermesGatewayProbe | null;
      envPath: string | null;
      error: string;
    };

export async function configureRemoteHermesGateway(params: {
  desk: Pick<
    DeskClient,
    "saveGatewayApiKey" | "probeHermesGateway" | "listAgents" | "addAgent" | "updateAgent"
  >;
  storage: Pick<Storage, "getItem" | "setItem">;
  label: string;
  rawUrl: string;
  apiKey?: string;
  existingEnvPath?: string | null;
  agentMode: "add-default" | "update-existing";
  existingAgents?: readonly AgentSummary[];
}): Promise<ConfigureRemoteGatewayResult> {
  const cleanLabel = params.label.trim() || "Remote Hermes";
  const normalizedBase = normalizeHostBase(params.rawUrl);
  const validatedBase = validateHermesGatewayUrl(normalizedBase);
  if (!validatedBase) {
    return {
      ok: false,
      probe: null,
      envPath: null,
      error:
        "Enter a valid Hermes gateway URL with port :8642 (http:// or https://, no credentials or blocked addresses).",
    };
  }
  const canonicalOrigin = validatedBase.replace(/\/p\/[^/]+\/v1$/, "").replace(/\/v1$/, "");
  const probeEndpoint = validatedBase.endsWith("/v1") ? validatedBase : `${canonicalOrigin}/v1`;

  let envPath = params.existingEnvPath?.trim() ? params.existingEnvPath.trim() : null;
  const trimmedKey = params.apiKey?.trim() ?? "";
  if (trimmedKey.length > 0) {
    try {
      envPath = await params.desk.saveGatewayApiKey(cleanLabel, trimmedKey, canonicalOrigin);
    } catch (err: unknown) {
      return { ok: false, probe: null, envPath: null, error: mcpSettingsFailure(err) };
    }
  }

  let probe: HermesGatewayProbe;
  try {
    probe = await params.desk.probeHermesGateway(probeEndpoint, envPath);
  } catch (err: unknown) {
    return { ok: false, probe: null, envPath, error: mcpSettingsFailure(err) };
  }

  if (!probe.ok) {
    const rawErr = probe.error?.trim() || "Gateway probe failed — verify URL, firewall, and API key.";
    return {
      ok: false,
      probe,
      envPath,
      error: sanitizeDiagnosticsText(rawErr),
    };
  }

  // Persist HomelabHost (deduped by origin)
  const existingHosts = readHomelabHosts(params.storage);
  const existingMatch = existingHosts.find((h) => sameGatewayOrigin(h.hostUrl, canonicalOrigin));
  const savedHost: HomelabHost = existingMatch
    ? {
        ...existingMatch,
        label: cleanLabel,
        hostUrl: canonicalOrigin,
        envPath: envPath ?? existingMatch.envPath,
      }
    : {
        id: `host-${Date.now()}`,
        label: cleanLabel,
        hostUrl: canonicalOrigin,
        envPath: envPath ?? "",
      };
  const nextHosts = existingMatch
    ? existingHosts.map((h) => (h.id === existingMatch.id ? savedHost : h))
    : [...existingHosts, savedHost];
  writeHomelabHosts(params.storage, nextHosts);

  const agents = params.existingAgents
    ? [...params.existingAgents]
    : await params.desk.listAgents().catch(() => []);
  const existingAgent = agents.find(
    (a) => a.endpoint && sameGatewayOrigin(a.endpoint, canonicalOrigin),
  );
  const model = probe.models[0] ?? "hermes-agent";
  let agent: AgentSummary | null = existingAgent ?? null;

  if (existingAgent) {
    if (params.agentMode === "update-existing") {
      agent = await params.desk.updateAgent(
        existingAgent.id,
        existingAgent.name,
        existingAgent.role,
        existingAgent.endpoint ?? probeEndpoint,
        existingAgent.model ?? model,
        existingAgent.profile ?? "default",
        envPath ?? existingAgent.env_path,
      );
    }
  } else if (params.agentMode === "add-default") {
    agent = await params.desk.addAgent(
      cleanLabel,
      "Hermes Agent",
      probeEndpoint,
      model,
      "default",
      envPath,
    );
  }

  return { ok: true, probe, host: savedHost, envPath, agent };
}

export type RemoteQuickConnectResult =
  | {
      ok: true;
      code: string;
      formattedCode: string;
      mcpUrl: string;
      prompt: string;
      expiresAtMs: number;
    }
  | { ok: false; error: string };

export async function issueRemoteMcpQuickConnect(params: {
  desk: Pick<DeskClient, "setDeskSettings" | "rebindMcpListener" | "createMcpPairingCode">;
  bindIp: string;
  port: number;
  confirmed: boolean;
  /** Skip saving/rebinding when the caller already saved the bind IP & port in Step 1. */
  skipSaveAndRebind?: boolean;
  now?: () => number;
}): Promise<RemoteQuickConnectResult> {
  if (!params.confirmed) {
    return {
      ok: false,
      error: "Confirm the mesh/LAN bind IP before exposing Desk MCP beyond 127.0.0.1.",
    };
  }
  if (!isValidRemoteBindIpv4(params.bindIp)) {
    return {
      ok: false,
      error: "Select a valid non-loopback mesh or LAN IPv4 address (never 127.0.0.1).",
    };
  }
  if (!Number.isInteger(params.port) || params.port < 1 || params.port > 65535) {
    return { ok: false, error: "MCP port must be from 1 to 65535." };
  }

  const candidateUrl = `http://${params.bindIp}:${params.port}/mcp`;
  const mcpUrl = normalizeSafeHttpUrl(candidateUrl);
  if (!mcpUrl) {
    return { ok: false, error: "Invalid Desk MCP URL." };
  }

  try {
    if (!params.skipSaveAndRebind) {
      await saveMcpSettings(params.desk, String(params.port), params.bindIp);
    }
    const pair = await params.desk.createMcpPairingCode();
    const digits = pair.code.replace(/\D/g, "");
    if (digits.length !== 6) {
      return { ok: false, error: "Invalid pairing code returned by Desk host." };
    }
    const nowFn = params.now ?? Date.now;
    const expiresAtMs = nowFn() + Math.max(1, pair.expires_in_secs) * 1000;
    return {
      ok: true,
      code: digits,
      formattedCode: formatPairingCode(digits),
      mcpUrl,
      prompt: buildQuickConnectPrompt(mcpUrl, digits),
      expiresAtMs,
    };
  } catch (err: unknown) {
    return { ok: false, error: mcpSettingsFailure(err) };
  }
}
