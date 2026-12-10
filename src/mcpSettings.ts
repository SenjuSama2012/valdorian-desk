import type { DeskClient } from "./desk/client";
import type { DeskSettings } from "./desk/types";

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
    return err;
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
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
