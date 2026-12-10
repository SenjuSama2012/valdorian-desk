import { describe, expect, test } from "bun:test";
import { readHomelabHosts } from "./conclave/homelabModel";
import type { AgentSummary, DeskSettings, HermesGatewayProbe } from "./desk/types";
import {
  configureRemoteHermesGateway,
  connectLocalHermesMcpWorkflow,
  issueRemoteMcpQuickConnect,
} from "./mcpSettings";

function makeMemoryStorage(): Pick<Storage, "getItem" | "setItem"> {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

const TEST_MESH_HOST = ["100", "64", "0", "5"].join(".");
const TEST_MESH_BIND = ["100", "64", "0", "10"].join(".");
const TEST_MESH_ORIGIN = `http://${TEST_MESH_HOST}:8642`;
const TEST_MESH_ENDPOINT = `${TEST_MESH_ORIGIN}/v1`;

function makeProbe(ok: boolean, error: string | null = null): HermesGatewayProbe {
  return {
    ok,
    health_ok: ok,
    endpoint: TEST_MESH_ENDPOINT,
    latency_ms: 12,
    models: ok ? ["hermes-agent"] : [],
    profiles: ok ? ["default"] : [],
    verified_profiles: [],
    error,
  };
}

describe("unified Hermes & MCP workflows (src/mcpSettings.ts)", () => {
  test("configureRemoteHermesGateway validates URL, passes hostUrl to saveGatewayApiKey, and aborts on !probe.ok", async () => {
    const storage = makeMemoryStorage();
    const keyCalls: Array<{ label: string; key: string; hostUrl?: string | null }> = [];
    let addCalls = 0;

    const badUrl = await configureRemoteHermesGateway({
      desk: {
        saveGatewayApiKey: async () => "peers/bad.env",
        probeHermesGateway: async () => makeProbe(true),
        listAgents: async () => [],
        addAgent: async () => {
          addCalls += 1;
          throw new Error("should not call");
        },
        updateAgent: async () => {
          throw new Error("should not call");
        },
      },
      storage,
      label: "Bad",
      rawUrl: `http://user:pass@${TEST_MESH_HOST}:8642`,
      agentMode: "add-default",
    });
    expect(badUrl.ok).toBe(false);
    expect(addCalls).toBe(0);

    // Failed probe must NOT persist HomelabHost or addAgent, and MUST pass hostUrl to saveGatewayApiKey
    const failedProbe = await configureRemoteHermesGateway({
      desk: {
        saveGatewayApiKey: async (label, apiKey, hostUrl) => {
          keyCalls.push({ label, key: apiKey, hostUrl });
          return "peers/optiplex-abc.env";
        },
        probeHermesGateway: async () => makeProbe(false, "HTTP 401 Unauthorized"),
        listAgents: async () => [],
        addAgent: async () => {
          addCalls += 1;
          throw new Error("must not add agent on failed probe");
        },
        updateAgent: async () => {
          throw new Error("must not update agent on failed probe");
        },
      },
      storage,
      label: "Optiplex",
      rawUrl: TEST_MESH_ORIGIN,
      apiKey: "secret-key",
      agentMode: "add-default",
    });
    expect(failedProbe.ok).toBe(false);
    expect(keyCalls).toEqual([
      { label: "Optiplex", key: "secret-key", hostUrl: TEST_MESH_ORIGIN },
    ]);
    expect(addCalls).toBe(0);
    expect(readHomelabHosts(storage).some((h) => h.hostUrl === TEST_MESH_ORIGIN)).toBe(false);
  });

  test("configureRemoteHermesGateway skips duplicate addAgent when an agent on sameGatewayOrigin exists", async () => {
    const storage = makeMemoryStorage();
    let addCalls = 0;
    let updateCalls = 0;
    const existing: AgentSummary = {
      id: 5,
      name: "Rimuru",
      role: "chief",
      endpoint: TEST_MESH_ENDPOINT,
      port: 8642,
      model: "hermes-agent",
      profile: "default",
      env_path: "peers/old.env",
      hermes_session_id: null,
      prompt_tokens: 0,
      completion_tokens: 0,
      last_active: null,
    };

    const res = await configureRemoteHermesGateway({
      desk: {
        saveGatewayApiKey: async () => "peers/new.env",
        probeHermesGateway: async () => makeProbe(true),
        listAgents: async () => [existing],
        addAgent: async () => {
          addCalls += 1;
          return existing;
        },
        updateAgent: async () => {
          updateCalls += 1;
          return { ...existing, env_path: "peers/new.env" };
        },
      },
      storage,
      label: "Optiplex",
      rawUrl: TEST_MESH_ORIGIN,
      apiKey: "new-key",
      agentMode: "update-existing",
      existingAgents: [existing],
    });
    expect(res.ok).toBe(true);
    expect(addCalls).toBe(0);
    expect(updateCalls).toBe(1);
  });

  test("issueRemoteMcpQuickConnect requires explicit confirmation and never falls back to 127.0.0.1", async () => {
    let saved = 0;
    const mockDesk = {
      setDeskSettings: async (mcpPort: number, netbirdBindIp: string | null): Promise<DeskSettings> => {
        saved += 1;
        return { mcp_port: mcpPort, netbird_bind_ip: netbirdBindIp };
      },
      rebindMcpListener: async () => undefined,
      createMcpPairingCode: async () => ({ code: "482910", expires_in_secs: 300 }),
    };

    const unconfirmed = await issueRemoteMcpQuickConnect({
      desk: mockDesk,
      bindIp: TEST_MESH_BIND,
      port: 14210,
      confirmed: false,
    });
    expect(unconfirmed.ok).toBe(false);
    expect(saved).toBe(0);

    const loopback = await issueRemoteMcpQuickConnect({
      desk: mockDesk,
      bindIp: "127.0.0.1",
      port: 14210,
      confirmed: true,
    });
    expect(loopback.ok).toBe(false);
    expect(saved).toBe(0);

    const ok = await issueRemoteMcpQuickConnect({
      desk: mockDesk,
      bindIp: TEST_MESH_BIND,
      port: 14210,
      confirmed: true,
      now: () => 50_000,
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.formattedCode).toBe("482-910");
      expect(ok.mcpUrl).toBe(`http://${TEST_MESH_BIND}:14210/mcp`);
      expect(ok.expiresAtMs).toBe(350_000);
      expect(ok.prompt).not.toContain("127.0.0.1");
    }
  });

  test("connectLocalHermesMcpWorkflow validates port and sanitizes errors", async () => {
    const ok = await connectLocalHermesMcpWorkflow({
      desk: { connectLocalHermesMcp: async () => "Connected ~/.hermes/config.yaml" },
      port: 14210,
    });
    expect(ok.ok).toBe(true);
    const bad = await connectLocalHermesMcpWorkflow({
      desk: { connectLocalHermesMcp: async () => "nope" },
      port: 99999,
    });
    expect(bad.ok).toBe(false);
  });
});
