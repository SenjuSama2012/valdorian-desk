import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DeskProvider, type DeskHost, type HermesGatewayProbe } from "../desk";
import { createPreviewDeskClient } from "../desk/previewAdapter";
import {
  createHomelabHealthStore,
  HomelabHealthProvider,
  useHomelabHealth,
  type HomelabHostStorage,
} from "./homelabHealth";
import { readHomelabHosts, writeHomelabHosts, type HomelabHost } from "./homelabModel";

function makeMemoryStorage(): HomelabHostStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

function makeProbe(endpoint: string, ok: boolean, error: string | null = null): HermesGatewayProbe {
  return {
    ok,
    health_ok: ok,
    endpoint,
    latency_ms: 14,
    models: ok ? ["hermes-agent"] : [],
    profiles: ok ? ["default"] : [],
    verified_profiles: [],
    error,
  };
}

describe("createHomelabHealthStore", () => {
  test("manages host CRUD (add, update, reorder, remove, refresh) and persists to storage", () => {
    const desk = createPreviewDeskClient();
    const storage = makeMemoryStorage();
    const store = createHomelabHealthStore({ desk, storage });
    let notifications = 0;
    const unsubscribe = store.subscribe(() => {
      notifications += 1;
    });

    expect(store.getSnapshot().hosts).toHaveLength(1);
    expect(store.getSnapshot().hosts[0]?.id).toBe("local");

    const added = store.addHost({
      id: "optiplex",
      label: "Optiplex",
      hostUrl: "http://optiplex.example.test:8642",
      envPath: "peers/optiplex.env",
    });
    expect(added.id).toBe("optiplex");
    expect(store.getSnapshot().hosts.map((h) => h.id)).toEqual(["local", "optiplex"]);
    expect(readHomelabHosts(storage).map((h) => h.id)).toEqual(["local", "optiplex"]);

    const updated = store.updateHost("optiplex", { label: "Optiplex Mesh" });
    expect(updated?.label).toBe("Optiplex Mesh");
    expect(store.updateHost("missing", { label: "Nope" })).toBeNull();

    const reordered = store.reorderHosts(1, "up");
    expect(reordered.map((h) => h.id)).toEqual(["optiplex", "local"]);
    expect(readHomelabHosts(storage).map((h) => h.id)).toEqual(["optiplex", "local"]);

    // Builtin local gateway cannot be removed
    expect(store.removeHost("local")).toBe(false);
    expect(store.getSnapshot().hosts).toHaveLength(2);

    // Custom host can be removed and cleans up its probe cache
    store.setHostProbe("optiplex", makeProbe(added.hostUrl, true));
    expect(store.getSnapshot().hostProbes["optiplex"]?.ok).toBe(true);
    expect(store.removeHost("optiplex")).toBe(true);
    expect(store.getSnapshot().hosts.map((h) => h.id)).toEqual(["local"]);
    expect(store.getSnapshot().hostProbes["optiplex"]).toBeUndefined();

    // External storage write is picked up by refreshHosts()
    const externalHosts: HomelabHost[] = [
      { id: "local", label: "Local Gateway", hostUrl: "http://127.0.0.1:8642", envPath: "", builtin: true },
      { id: "mainrig", label: "MainRig", hostUrl: "http://mainrig.example.test:8642", envPath: "" },
    ];
    writeHomelabHosts(storage, externalHosts);
    const refreshed = store.refreshHosts();
    expect(refreshed.map((h) => h.id)).toEqual(["local", "mainrig"]);
    expect(store.getSnapshot().hosts.map((h) => h.id)).toEqual(["local", "mainrig"]);
    expect(notifications).toBeGreaterThan(0);

    unsubscribe();
    store.dispose();
  });

  test("probes single host and full cluster via injected DeskHost and tracks probing state", async () => {
    const baseDesk = createPreviewDeskClient();
    const probedUrls: string[] = [];
    const desk: DeskHost = {
      ...baseDesk,
      probeHermesGateway: async (hostUrl) => {
        probedUrls.push(hostUrl);
        if (hostUrl.includes("offline")) {
          throw new Error("Connection refused");
        }
        return makeProbe(hostUrl, true);
      },
    };
    const storage = makeMemoryStorage();
    const store = createHomelabHealthStore({ desk, storage });

    const offlineHost = store.addHost({
      id: "offline-box",
      label: "Offline Box",
      hostUrl: "http://offline.example.test:8642",
      envPath: "",
    });

    const singleResult = await store.probeHost(offlineHost);
    expect(singleResult.ok).toBe(false);
    expect(singleResult.error).toContain("Connection refused");
    expect(store.getSnapshot().probingHostIds["offline-box"]).toBe(false);
    expect(store.getSnapshot().hostProbes["offline-box"]?.ok).toBe(false);

    await store.probeAllHosts();
    expect(store.getSnapshot().probingCluster).toBe(false);
    expect(store.getSnapshot().hostProbes["local"]?.ok).toBe(true);
    expect(store.getSnapshot().hostProbes["offline-box"]?.ok).toBe(false);
    expect(probedUrls).toContain("http://127.0.0.1:8642");
    expect(probedUrls).toContain("http://offline.example.test:8642");

    store.dispose();
  });

  test("drains queued offline outbox items when a gateway probes online", async () => {
    const baseDesk = createPreviewDeskClient();
    const agents = await baseDesk.listAgents();
    const firstAgent = agents[0];
    expect(firstAgent).toBeDefined();

    const streamedPrompts: string[] = [];
    let claimedOnce = false;
    const desk: DeskHost = {
      ...baseDesk,
      probeHermesGateway: async (hostUrl) => makeProbe(hostUrl, true),
      listAgents: async () =>
        firstAgent
          ? [{ ...firstAgent, endpoint: "http://127.0.0.1:8642/v1" }]
          : [],
      listOfflineOutbox: async () =>
        firstAgent
          ? [
              {
                id: 99,
                scope_kind: "agent",
                scope_id: String(firstAgent.id),
                agent_id: firstAgent.id,
                gateway_origin: "http://127.0.0.1:8642",
                prompt: "Queued offline prompt",
                status: "queued",
                last_error: null,
                created_at: "2026-12-16T00:00:00Z",
                updated_at: "2026-12-16T00:00:00Z",
              },
            ]
          : [],
      claimNextOfflineOutboxItem: async () => {
        if (claimedOnce || !firstAgent) {
          return null;
        }
        claimedOnce = true;
        return {
          id: 99,
          scope_kind: "agent",
          scope_id: String(firstAgent.id),
          agent_id: firstAgent.id,
          gateway_origin: "http://127.0.0.1:8642",
          prompt: "Queued offline prompt",
          status: "sending",
          last_error: null,
          created_at: "2026-12-16T00:00:00Z",
          updated_at: "2026-12-16T00:00:00Z",
        };
      },
      streamAgentChat: async (_agentId, prompt) => {
        streamedPrompts.push(prompt);
        return [
          {
            id: 1,
            agent_id: firstAgent?.id ?? 1,
            role: "assistant",
            content: "Delivered",
            created_at: "2026-12-16T00:00:01Z",
            turn_id: "outbox-1",
            thinking: null,
            tool_calls: null,
          },
        ];
      },
    };

    const storage = makeMemoryStorage();
    const bellTitles: string[] = [];
    const store = createHomelabHealthStore({
      desk,
      storage,
      onBellEvent: (ev) => bellTitles.push(ev.title),
    });

    await store.probeHost(store.getSnapshot().hosts[0] ?? {
      id: "local",
      label: "Local Gateway",
      hostUrl: "http://127.0.0.1:8642",
      envPath: "",
      builtin: true,
    });
    // Allow async drain microtasks to settle
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(streamedPrompts).toEqual(["Queued offline prompt"]);
    expect(bellTitles).toEqual(["Offline turn delivered"]);
    store.dispose();
  });

  test("StrictMode remount (dispose -> activate) preserves subscribers and resumes probe updates", async () => {
    const desk = createPreviewDeskClient();
    const storage = makeMemoryStorage();
    const store = createHomelabHealthStore({ desk, storage });
    let notifications = 0;
    const unsubscribe = store.subscribe(() => {
      notifications += 1;
    });

    // Simulate React.StrictMode dev mount -> cleanup -> remount on same memoized store.
    store.activate();
    store.dispose();
    store.activate();

    const added = store.addHost({
      label: "StrictMode Host",
      hostUrl: "http://198.51.100.42:8642",
      envPath: "",
    });
    expect(notifications).toBeGreaterThan(0);

    const beforeProbe = notifications;
    await store.probeHost(added);
    expect(notifications).toBeGreaterThan(beforeProbe);
    expect(store.getSnapshot().hostProbes[added.id]).toBeDefined();

    unsubscribe();
    store.dispose();
  });
});

describe("HomelabHealthProvider & useHomelabHealth", () => {
  function ProbeConsumer() {
    const { hosts, probingCluster } = useHomelabHealth();
    return createElement(
      "div",
      null,
      `hosts:${hosts.map((h) => h.label).join(",")}|probing:${String(probingCluster)}`,
    );
  }

  test("provides hosts from injected storage inside HomelabHealthProvider", () => {
    const storage = makeMemoryStorage();
    writeHomelabHosts(storage, [
      { id: "local", label: "Local Gateway", hostUrl: "http://127.0.0.1:8642", envPath: "", builtin: true },
      { id: "nas", label: "Vault NAS", hostUrl: "http://nas.example.test:8642", envPath: "" },
    ]);
    const html = renderToStaticMarkup(
      createElement(DeskProvider, {
        host: createPreviewDeskClient(),
        children: createElement(HomelabHealthProvider, {
          storage,
          children: createElement(ProbeConsumer),
        }),
      }),
    );
    expect(html).toContain("hosts:Local Gateway,Vault NAS|probing:false");
  });

  test("falls back safely when rendered outside HomelabHealthProvider", () => {
    const html = renderToStaticMarkup(createElement(ProbeConsumer));
    expect(html).toContain("hosts:Local Gateway|probing:false");
  });
});
