import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useVisibilityPoll } from "@/components/status-bar/statusBarModel";
import { errorMessage, useDesk, type HermesGatewayProbe, type OfflineOutboxItem } from "@/desk";
import { useOptionalVoxBell } from "@/desk/voxBell";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { readHomelabHosts, type HomelabHost } from "./homelabModel";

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

export type HomelabHealthContextValue = {
  hosts: readonly HomelabHost[];
  hostProbes: Readonly<Record<string, HermesGatewayProbe>>;
  probingCluster: boolean;
  pollHomelab: () => Promise<void>;
  drainOutboxForOrigin: (gatewayOrigin: string) => Promise<void>;
};

const HomelabHealthContext = createContext<HomelabHealthContextValue | null>(null);

export function HomelabHealthProvider({ children }: { children: ReactNode }) {
  const desk = useDesk();
  const voxBell = useOptionalVoxBell();
  const [hosts, setHosts] = useState<HomelabHost[]>(() => readHomelabHosts(localStorage));
  const [hostProbes, setHostProbes] = useState<Record<string, HermesGatewayProbe>>({});
  const [probingCluster, setProbingCluster] = useState(false);

  const drainingOriginsRef = useRef<Set<string>>(new Set());
  const prevOnlineByOriginRef = useRef<Map<string, boolean>>(new Map());

  const drainOutboxForOrigin = useCallback(
    async (rawOrigin: string) => {
      const gatewayOrigin = normalizeGatewayOrigin(rawOrigin);
      if (!gatewayOrigin || drainingOriginsRef.current.has(gatewayOrigin)) {
        return;
      }
      drainingOriginsRef.current.add(gatewayOrigin);
      let deliveredCount = 0;
      let lastAgentName = "";

      try {
        while (true) {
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
        drainingOriginsRef.current.delete(gatewayOrigin);
        if (deliveredCount > 0 && voxBell) {
          voxBell.pushBellEvent({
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
    },
    [desk, voxBell],
  );

  const pollHomelab = useCallback(async () => {
    const currentHosts = readHomelabHosts(localStorage);
    setHosts(currentHosts);
    setProbingCluster(true);
    try {
      const results = await Promise.all(
        currentHosts.map(async (host) => {
          try {
            const probe = await desk.probeHermesGateway(
              host.hostUrl,
              host.envPath.trim().length > 0 ? host.envPath.trim() : null,
            );
            return [host.id, probe] as const;
          } catch {
            const fallback: HermesGatewayProbe = {
              ok: false,
              health_ok: false,
              endpoint: host.hostUrl,
              latency_ms: 0,
              models: [],
              profiles: [],
              verified_profiles: [],
              error: "Unreachable",
            };
            const pair: [string, HermesGatewayProbe] = [host.id, fallback];
            return pair;
          }
        }),
      );
      const next: Record<string, HermesGatewayProbe> = {};
      const onlineOrigins = new Set<string>();
      for (const [id, probe] of results) {
        next[id] = probe;
      }
      for (const host of currentHosts) {
        const probe = next[host.id];
        const origin = normalizeGatewayOrigin(host.hostUrl);
        if (!origin || !probe) {
          continue;
        }
        prevOnlineByOriginRef.current.set(origin, probe.ok);
        if (probe.ok) {
          onlineOrigins.add(origin);
        }
      }
      setHostProbes(next);

      if (onlineOrigins.size > 0) {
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
    } finally {
      setProbingCluster(false);
    }
  }, [desk, drainOutboxForOrigin]);

  useVisibilityPoll(() => {
    void pollHomelab();
  }, 60_000);

  const value = useMemo<HomelabHealthContextValue>(
    () => ({ hosts, hostProbes, probingCluster, pollHomelab, drainOutboxForOrigin }),
    [hosts, hostProbes, probingCluster, pollHomelab, drainOutboxForOrigin],
  );

  return (
    <HomelabHealthContext.Provider value={value}>{children}</HomelabHealthContext.Provider>
  );
}

export function useHomelabHealth(): HomelabHealthContextValue {
  const ctx = useContext(HomelabHealthContext);
  if (!ctx) {
    throw new Error("HomelabHealthProvider is missing");
  }
  return ctx;
}

export function useOptionalHomelabHealth(): HomelabHealthContextValue | null {
  return useContext(HomelabHealthContext);
}
