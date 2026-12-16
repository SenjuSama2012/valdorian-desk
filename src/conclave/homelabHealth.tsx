import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useVisibilityPoll } from "@/components/status-bar/statusBarModel";
import {
  errorMessage,
  useDesk,
  type DeskHost,
  type HermesGatewayProbe,
  type OfflineOutboxItem,
} from "@/desk";
import { useOptionalVoxBell, type PushVoxBellInput } from "@/desk/voxBell";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import {
  DEFAULT_HOMELAB_HOSTS,
  readHomelabHosts,
  reorderHomelabHosts,
  writeHomelabHosts,
  type HomelabHost,
} from "./homelabModel";

export const OFFLINE_OUTBOX_CHANGED_EVENT = "desk:offline-outbox-changed";

export function notifyOfflineOutboxChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OFFLINE_OUTBOX_CHANGED_EVENT));
  }
}

export function normalizeGatewayOrigin(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol.toLowerCase();
    if (protocol !== "http:" && protocol !== "https:") {
      return null;
    }
    const origin = parsed.origin;
    if (!origin || origin === "null") {
      return null;
    }
    return origin;
  } catch {
    return null;
  }
}

const NON_OFFLINE_ERROR_RE =
  /\b(400|401|403|404|422)\b|unauthorized|forbidden|invalid api key|authentication|bad request|validation|app is locked|desk is locked/i;

const NETWORK_OFFLINE_ERROR_RE =
  /econnrefused|connection refused|failed to fetch|networkerror|network error|unreachable|offline|timed out|timeout|enotfound|ehostunreach|enetunreach|econnreset|socket hang up|connection reset|could not connect|connect error|error sending request|tcp connect|dns|\b(502|503|504)\b|bad gateway|service unavailable|gateway timeout/i;

export function isNetworkOrUnreachableError(raw: string | null | undefined): boolean {
  if (!raw) {
    return false;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return false;
  }
  if (NON_OFFLINE_ERROR_RE.test(trimmed)) {
    return false;
  }
  return NETWORK_OFFLINE_ERROR_RE.test(trimmed);
}

function isAppLockedError(raw: string): boolean {
  return /app is locked|desk is locked|unlock.*desk/i.test(raw);
}

function makeOutboxTurnId(itemId: number): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `outbox-${crypto.randomUUID()}`;
  }
  return `outbox-${itemId}-${Date.now()}`;
}

export type HomelabHostStorage = Pick<Storage, "getItem" | "setItem">;

export type AddHomelabHostInput = Omit<HomelabHost, "id"> & { id?: string };

export type UpdateHomelabHostPatch = Partial<Pick<HomelabHost, "label" | "hostUrl" | "envPath">>;

export type HomelabHealthSnapshot = {
  hosts: readonly HomelabHost[];
  hostProbes: Readonly<Record<string, HermesGatewayProbe>>;
  probingHostIds: Readonly<Record<string, boolean>>;
  probingCluster: boolean;
};

export type HomelabHealthActions = {
  addHost: (input: AddHomelabHostInput) => HomelabHost;
  updateHost: (id: string, patch: UpdateHomelabHostPatch) => HomelabHost | null;
  removeHost: (id: string) => boolean;
  reorderHosts: (index: number, direction: "up" | "down") => HomelabHost[];
  refreshHosts: () => HomelabHost[];
  setHostProbe: (hostId: string, probe: HermesGatewayProbe) => void;
  probeHost: (host: HomelabHost) => Promise<HermesGatewayProbe>;
  probeAllHosts: () => Promise<void>;
  pollHomelab: () => Promise<void>;
  drainOutboxForOrigin: (gatewayOrigin: string) => Promise<void>;
};

export type HomelabHealthContextValue = HomelabHealthSnapshot & HomelabHealthActions;

export type HomelabHealthStore = HomelabHealthActions & {
  getSnapshot: () => HomelabHealthSnapshot;
  subscribe: (listener: () => void) => () => void;
  activate: () => void;
  dispose: () => void;
};

type HomelabHealthStoreDesk = Pick<
  DeskHost,
  | "probeHermesGateway"
  | "listOfflineOutbox"
  | "claimNextOfflineOutboxItem"
  | "listAgents"
  | "updateOfflineOutboxStatus"
  | "deleteOfflineOutboxItem"
  | "streamAgentChat"
  | "roomSay"
  | "streamScopedTurn"
>;

function getDefaultStorage(): HomelabHostStorage | null {
  return typeof localStorage !== "undefined" ? localStorage : null;
}

function readHostsFromStorage(storage: HomelabHostStorage | null): HomelabHost[] {
  if (!storage) {
    return DEFAULT_HOMELAB_HOSTS.map((host) => ({ ...host }));
  }
  return readHomelabHosts(storage);
}

function makeErrorProbe(endpoint: string, err: unknown): HermesGatewayProbe {
  const msg = errorMessage(err).trim();
  return {
    ok: false,
    health_ok: false,
    endpoint,
    latency_ms: 0,
    models: [],
    profiles: [],
    verified_profiles: [],
    error: msg.length > 0 ? msg : "Unreachable",
  };
}

export function createHomelabHealthStore(options: {
  desk: HomelabHealthStoreDesk;
  storage?: HomelabHostStorage | null;
  onBellEvent?: (event: PushVoxBellInput) => void;
}): HomelabHealthStore {
  const { desk, onBellEvent } = options;
  const resolvedStorage = options.storage === undefined ? getDefaultStorage() : options.storage;

  let snapshot: HomelabHealthSnapshot = {
    hosts: readHostsFromStorage(resolvedStorage),
    hostProbes: {},
    probingHostIds: {},
    probingCluster: false,
  };
  let disposed = false;

  const listeners = new Set<() => void>();
  const drainingOrigins = new Set<string>();
  const prevOnlineByOrigin = new Map<string, boolean>();

  function emit(): void {
    if (disposed) {
      return;
    }
    for (const listener of listeners) {
      listener();
    }
  }

  function updateSnapshot(patch: Partial<HomelabHealthSnapshot>): void {
    snapshot = { ...snapshot, ...patch };
    emit();
  }

  function persistHosts(next: HomelabHost[]): void {
    if (resolvedStorage) {
      writeHomelabHosts(resolvedStorage, next);
    }
    updateSnapshot({ hosts: next });
  }

  const drainOutboxForOrigin = async (rawOrigin: string): Promise<void> => {
    const gatewayOrigin = normalizeGatewayOrigin(rawOrigin);
    if (!gatewayOrigin || drainingOrigins.has(gatewayOrigin)) {
      return;
    }
    drainingOrigins.add(gatewayOrigin);
    let deliveredCount = 0;
    let lastAgentName = "";

    try {
      while (!disposed) {
        let claimed: OfflineOutboxItem | null = null;
        try {
          claimed = await desk.claimNextOfflineOutboxItem(gatewayOrigin);
        } catch {
          // AppLock locked or store unavailable — stop quietly.
          break;
        }
        if (!claimed) {
          break;
        }
        notifyOfflineOutboxChanged();

        let agents;
        try {
          agents = await desk.listAgents();
        } catch {
          // AppLock locked — teardown handles stale sending rows.
          break;
        }

        const agent = agents.find((candidate) => candidate.id === claimed.agent_id) ?? null;
        const agentOrigin = agent ? normalizeGatewayOrigin(agent.endpoint) : null;
        if (!agent || agentOrigin !== claimed.gateway_origin) {
          await desk
            .updateOfflineOutboxStatus(claimed.id, "failed", "Agent endpoint changed")
            .catch(() => undefined);
          notifyOfflineOutboxChanged();
          continue;
        }

        const turnId = makeOutboxTurnId(claimed.id);
        const noopEvent = () => undefined;

        try {
          if (claimed.scope_kind === "agent") {
            await desk.streamAgentChat(claimed.agent_id, claimed.prompt, turnId, noopEvent);
          } else if (claimed.scope_kind === "room") {
            const roomId = Number(claimed.scope_id);
            if (!Number.isInteger(roomId) || roomId <= 0) {
              throw new Error("Invalid room target for offline outbox item.");
            }
            const outcome = await desk.roomSay({
              roomId,
              content: claimed.prompt,
              agentIds: [claimed.agent_id],
              fromAgentId: null,
              turnId,
              onEvent: noopEvent,
            });
            if (outcome.error) {
              throw new Error(outcome.error);
            }
          } else if (claimed.scope_kind === "scoped") {
            const threadId = Number(claimed.scope_id);
            if (!Number.isInteger(threadId) || threadId <= 0) {
              throw new Error("Invalid scoped thread target for offline outbox item.");
            }
            await desk.streamScopedTurn(threadId, claimed.prompt, turnId, noopEvent);
          } else {
            throw new Error("Unsupported offline outbox scope.");
          }

          // Transition off 'sending' first so deleteOfflineOutboxItem's TOCTOU guard permits deletion.
          await desk
            .updateOfflineOutboxStatus(claimed.id, "failed", null)
            .catch(() => undefined);
          await desk.deleteOfflineOutboxItem(claimed.id).catch(() => undefined);
          deliveredCount += 1;
          lastAgentName = agent.name;
          notifyOfflineOutboxChanged();
        } catch (err: unknown) {
          const rawErr = errorMessage(err);
          if (isAppLockedError(rawErr)) {
            break;
          }
          const redacted =
            sanitizeDiagnosticsText(rawErr).trim().slice(0, 240) || "Offline dispatch failed.";
          await desk
            .updateOfflineOutboxStatus(claimed.id, "failed", redacted)
            .catch(() => undefined);
          notifyOfflineOutboxChanged();
          if (isNetworkOrUnreachableError(rawErr)) {
            // Gateway became unreachable again — stop draining remaining items for this origin.
            break;
          }
        }
      }
    } finally {
      drainingOrigins.delete(gatewayOrigin);
      if (deliveredCount > 0 && onBellEvent && !disposed) {
        onBellEvent({
          category: "agent",
          severity: "info",
          title:
            deliveredCount === 1
              ? "Offline turn delivered"
              : `${deliveredCount} offline turns delivered`,
          detail:
            deliveredCount === 1
              ? `Delivered queued prompt to ${lastAgentName || "Hermes"} (${gatewayOrigin}).`
              : `Delivered ${deliveredCount} queued prompts to ${gatewayOrigin}.`,
          jumpRoute: "/chat",
        });
      }
    }
  };

  async function drainQueuedForOnlineOrigins(onlineOrigins: ReadonlySet<string>): Promise<void> {
    if (onlineOrigins.size === 0 || disposed) {
      return;
    }
    try {
      const outbox = await desk.listOfflineOutbox();
      const originsToDrain = new Set<string>();
      for (const item of outbox) {
        if (item.status === "queued" && onlineOrigins.has(item.gateway_origin)) {
          originsToDrain.add(item.gateway_origin);
        }
      }
      for (const origin of originsToDrain) {
        void drainOutboxForOrigin(origin);
      }
    } catch {
      // AppLock locked or store unavailable — skip silently.
    }
  }

  const addHost = (input: AddHomelabHostInput): HomelabHost => {
    const saved: HomelabHost = {
      id: input.id ?? `host-${Date.now().toString(36)}`,
      label: input.label,
      hostUrl: input.hostUrl,
      envPath: input.envPath,
      ...(input.builtin !== undefined ? { builtin: input.builtin } : {}),
    };
    persistHosts([...snapshot.hosts, saved]);
    return saved;
  };

  const updateHost = (id: string, patch: UpdateHomelabHostPatch): HomelabHost | null => {
    const existing = snapshot.hosts.find((host) => host.id === id);
    if (!existing) {
      return null;
    }
    const updated: HomelabHost = {
      ...existing,
      ...(patch.label !== undefined ? { label: patch.label } : {}),
      ...(patch.hostUrl !== undefined ? { hostUrl: patch.hostUrl } : {}),
      ...(patch.envPath !== undefined ? { envPath: patch.envPath } : {}),
    };
    persistHosts(snapshot.hosts.map((host) => (host.id === id ? updated : host)));
    return updated;
  };

  const removeHost = (id: string): boolean => {
    const existing = snapshot.hosts.find((host) => host.id === id);
    if (!existing || existing.builtin === true) {
      return false;
    }
    const nextHosts = snapshot.hosts.filter((host) => host.id !== id);
    const nextProbes: Record<string, HermesGatewayProbe> = { ...snapshot.hostProbes };
    delete nextProbes[id];
    const nextProbing: Record<string, boolean> = { ...snapshot.probingHostIds };
    delete nextProbing[id];
    if (resolvedStorage) {
      writeHomelabHosts(resolvedStorage, nextHosts);
    }
    updateSnapshot({
      hosts: nextHosts,
      hostProbes: nextProbes,
      probingHostIds: nextProbing,
    });
    return true;
  };

  const reorderHosts = (index: number, direction: "up" | "down"): HomelabHost[] => {
    const next = reorderHomelabHosts(snapshot.hosts, index, direction);
    persistHosts(next);
    return next;
  };

  const refreshHosts = (): HomelabHost[] => {
    const next = readHostsFromStorage(resolvedStorage);
    updateSnapshot({ hosts: next });
    return next;
  };

  const setHostProbe = (hostId: string, probe: HermesGatewayProbe): void => {
    updateSnapshot({
      hostProbes: { ...snapshot.hostProbes, [hostId]: probe },
    });
  };

  const probeHost = async (host: HomelabHost): Promise<HermesGatewayProbe> => {
    updateSnapshot({
      probingHostIds: { ...snapshot.probingHostIds, [host.id]: true },
    });
    let result: HermesGatewayProbe;
    try {
      result = await desk.probeHermesGateway(
        host.hostUrl,
        host.envPath.trim().length > 0 ? host.envPath.trim() : null,
      );
    } catch (err: unknown) {
      result = makeErrorProbe(host.hostUrl, err);
    }
    if (!disposed) {
      updateSnapshot({
        hostProbes: { ...snapshot.hostProbes, [host.id]: result },
        probingHostIds: { ...snapshot.probingHostIds, [host.id]: false },
      });
      const origin = normalizeGatewayOrigin(host.hostUrl);
      if (origin) {
        prevOnlineByOrigin.set(origin, result.ok);
        if (result.ok) {
          await drainQueuedForOnlineOrigins(new Set([origin]));
        }
      }
    }
    return result;
  };

  const probeAllHosts = async (): Promise<void> => {
    const currentHosts = readHostsFromStorage(resolvedStorage);
    const nextProbing: Record<string, boolean> = { ...snapshot.probingHostIds };
    for (const host of currentHosts) {
      nextProbing[host.id] = true;
    }
    updateSnapshot({
      hosts: currentHosts,
      probingCluster: true,
      probingHostIds: nextProbing,
    });

    try {
      const results = await Promise.all(
        currentHosts.map(async (host) => {
          let probe: HermesGatewayProbe;
          try {
            probe = await desk.probeHermesGateway(
              host.hostUrl,
              host.envPath.trim().length > 0 ? host.envPath.trim() : null,
            );
          } catch (err: unknown) {
            probe = makeErrorProbe(host.hostUrl, err);
          }
          if (!disposed) {
            updateSnapshot({
              hostProbes: { ...snapshot.hostProbes, [host.id]: probe },
              probingHostIds: { ...snapshot.probingHostIds, [host.id]: false },
            });
          }
          return [host.id, probe] as const;
        }),
      );

      if (disposed) {
        return;
      }

      const nextProbes: Record<string, HermesGatewayProbe> = {};
      const onlineOrigins = new Set<string>();
      for (const [id, probe] of results) {
        nextProbes[id] = probe;
      }
      for (const host of currentHosts) {
        const probe = nextProbes[host.id];
        const origin = normalizeGatewayOrigin(host.hostUrl);
        if (!origin || !probe) {
          continue;
        }
        prevOnlineByOrigin.set(origin, probe.ok);
        if (probe.ok) {
          onlineOrigins.add(origin);
        }
      }

      const clearedProbing: Record<string, boolean> = {};
      for (const host of currentHosts) {
        clearedProbing[host.id] = false;
      }
      updateSnapshot({
        hostProbes: nextProbes,
        probingHostIds: clearedProbing,
        probingCluster: false,
      });

      await drainQueuedForOnlineOrigins(onlineOrigins);
    } finally {
      if (!disposed && snapshot.probingCluster) {
        updateSnapshot({ probingCluster: false });
      }
    }
  };

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    activate: () => {
      disposed = false;
    },
    dispose: () => {
      disposed = true;
    },
    addHost,
    updateHost,
    removeHost,
    reorderHosts,
    refreshHosts,
    setHostProbe,
    probeHost,
    probeAllHosts,
    pollHomelab: probeAllHosts,
    drainOutboxForOrigin,
  };
}

const EMPTY_PROBES: Readonly<Record<string, HermesGatewayProbe>> = {};
const EMPTY_PROBING_IDS: Readonly<Record<string, boolean>> = {};

function createFallbackHomelabHealth(): HomelabHealthContextValue {
  const fallbackHosts = readHostsFromStorage(getDefaultStorage());
  return {
    hosts: fallbackHosts,
    hostProbes: EMPTY_PROBES,
    probingHostIds: EMPTY_PROBING_IDS,
    probingCluster: false,
    addHost: (input) => ({
      id: input.id ?? `host-${Date.now().toString(36)}`,
      label: input.label,
      hostUrl: input.hostUrl,
      envPath: input.envPath,
      ...(input.builtin !== undefined ? { builtin: input.builtin } : {}),
    }),
    updateHost: () => null,
    removeHost: () => false,
    reorderHosts: () => [...fallbackHosts],
    refreshHosts: () => readHostsFromStorage(getDefaultStorage()),
    setHostProbe: () => undefined,
    probeHost: async (host) =>
      makeErrorProbe(host.hostUrl, "HomelabHealthProvider is not mounted"),
    probeAllHosts: async () => undefined,
    pollHomelab: async () => undefined,
    drainOutboxForOrigin: async () => undefined,
  };
}

const HomelabHealthContext = createContext<HomelabHealthContextValue | null>(null);

export function HomelabHealthProvider({
  children,
  storage,
}: {
  children: ReactNode;
  storage?: HomelabHostStorage | null;
}) {
  const desk = useDesk();
  const voxBell = useOptionalVoxBell();
  const voxBellRef = useRef(voxBell);
  voxBellRef.current = voxBell;

  const store = useMemo(
    () =>
      createHomelabHealthStore({
        desk,
        storage,
        onBellEvent: (event) => voxBellRef.current?.pushBellEvent(event),
      }),
    [desk, storage],
  );

  useEffect(() => {
    store.activate();
    return () => {
      store.dispose();
    };
  }, [store]);

  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);

  useVisibilityPoll(() => {
    void store.probeAllHosts();
  }, 60_000);

  const value = useMemo<HomelabHealthContextValue>(
    () => ({
      hosts: snapshot.hosts,
      hostProbes: snapshot.hostProbes,
      probingHostIds: snapshot.probingHostIds,
      probingCluster: snapshot.probingCluster,
      addHost: store.addHost,
      updateHost: store.updateHost,
      removeHost: store.removeHost,
      reorderHosts: store.reorderHosts,
      refreshHosts: store.refreshHosts,
      setHostProbe: store.setHostProbe,
      probeHost: store.probeHost,
      probeAllHosts: store.probeAllHosts,
      pollHomelab: store.pollHomelab,
      drainOutboxForOrigin: store.drainOutboxForOrigin,
    }),
    [snapshot, store],
  );

  return (
    <HomelabHealthContext.Provider value={value}>{children}</HomelabHealthContext.Provider>
  );
}

export function useHomelabHealth(): HomelabHealthContextValue {
  const ctx = useContext(HomelabHealthContext);
  const fallback = useMemo<HomelabHealthContextValue | null>(
    () => (ctx ? null : createFallbackHomelabHealth()),
    [ctx],
  );
  if (ctx) {
    return ctx;
  }
  return fallback ?? createFallbackHomelabHealth();
}

export function useOptionalHomelabHealth(): HomelabHealthContextValue | null {
  return useContext(HomelabHealthContext);
}
