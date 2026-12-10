import { expect, test } from "bun:test";
import { createPreviewDeskClient } from "./desk/previewAdapter";

import { listenerErrorMessage } from "./mcpListenerError";
import { saveMcpSettings, type McpSettingsClient } from "./mcpSettings";
import type { DeskSettings } from "./desk/types";

test("a taken MCP port is the toast text", () => {
  expect(listenerErrorMessage("MCP port 14210 is already in use on 127.0.0.1.")).toBe(
    "MCP port 14210 is already in use on 127.0.0.1.",
  );
  expect(listenerErrorMessage("  MCP port 14211 is already in use on 100.64.0.8.  ")).toBe(
    "MCP port 14211 is already in use on 100.64.0.8.",
  );
  expect(listenerErrorMessage("   ")).toBeNull();
  expect(listenerErrorMessage(null)).toBeNull();
  expect(listenerErrorMessage({ message: "MCP port 14210 is already in use." })).toBeNull();
});

test("browser preview does not throw when nothing is listening", async () => {
  const preview = createPreviewDeskClient();
  let toasted = false;
  const stop = await preview.subscribeReady("mcp-listener-error", () => {
    toasted = true;
  });
  stop();
  expect(toasted).toBe(false);
  expect(await preview.mcpListenerError()).toBeNull();
});

test("saving a port or NetBird address stores settings and then rebinds", async () => {
  const calls: string[] = [];
  const client: McpSettingsClient = {
    async setDeskSettings(mcpPort, netbirdBindIp) {
      calls.push(`save:${mcpPort}:${netbirdBindIp ?? ""}`);
      const saved: DeskSettings = { mcp_port: mcpPort, netbird_bind_ip: netbirdBindIp };
      return saved;
    },
    async rebindMcpListener() {
      calls.push("rebind");
    },
  };

  const meshIp = [100, 64, 0, 8].join(".");
  const saved = await saveMcpSettings(client, " 14211 ", ` ${meshIp} `);
  expect(saved).toEqual({ mcp_port: 14211, netbird_bind_ip: meshIp });

  const cleared = await saveMcpSettings(client, "14210", "   ");
  expect(cleared.netbird_bind_ip).toBeNull();
  expect(calls).toEqual([`save:14211:${meshIp}`, "rebind", "save:14210:", "rebind"]);
});

test("a rejected save does not rebind the listener", async () => {
  let rebound = false;
  const lanIp = [192, 168, 1, 10].join(".");
  const client: McpSettingsClient = {
    async setDeskSettings() {
      throw new Error("Mesh VPN bind address must be inside the RFC 6598 range (Tailscale / NetBird).");
    },
    async rebindMcpListener() {
      rebound = true;
    },
  };

  await expect(saveMcpSettings(client, "14210", lanIp)).rejects.toThrow("RFC 6598");
  expect(rebound).toBe(false);
});

test("an address outside the RFC 6598 mesh range is rejected and the port stays", async () => {
  const client = createPreviewDeskClient();
  const lanIp = [192, 168, 1, 10].join(".");
  const meshIp = [100, 64, 0, 8].join(".");
  expect(await client.deskSettings()).toEqual({ mcp_port: 14210, netbird_bind_ip: null });

  await expect(client.setDeskSettings(14210, lanIp)).rejects.toThrow("RFC 6598");
  await expect(client.setDeskSettings(14210, "0.0.0.0")).rejects.toThrow("RFC 6598");
  await expect(client.setDeskSettings(14210, "127.0.0.1")).rejects.toThrow("RFC 6598");
  await expect(client.setDeskSettings(14210, "100.63.255.255")).rejects.toThrow("RFC 6598");
  await expect(client.setDeskSettings(14210, "100.128.0.1")).rejects.toThrow("RFC 6598");
  expect(await client.deskSettings()).toEqual({ mcp_port: 14210, netbird_bind_ip: null });

  const saved = await saveMcpSettings(client, "14211", meshIp);
  expect(saved).toEqual({ mcp_port: 14211, netbird_bind_ip: meshIp });
  const cleared = await saveMcpSettings(client, "14210", "   ");
  expect(cleared).toEqual({ mcp_port: 14210, netbird_bind_ip: null });
});

test("a port outside 1 to 65535 does not rebind", async () => {
  let called = false;
  const client: McpSettingsClient = {
    async setDeskSettings() {
      called = true;
      throw new Error("should not save");
    },
    async rebindMcpListener() {
      called = true;
    },
  };

  await expect(saveMcpSettings(client, "0", "")).rejects.toThrow("1 to 65535");
  await expect(saveMcpSettings(client, "65536", "")).rejects.toThrow("1 to 65535");
  await expect(saveMcpSettings(client, "nope", "")).rejects.toThrow("1 to 65535");
  expect(called).toBe(false);
});
