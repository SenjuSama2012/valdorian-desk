import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useVisibilityPoll } from "@/components/status-bar/statusBarModel";
import { useDesk, type HermesGatewayProbe } from "@/desk";
import { readHomelabHosts, type HomelabHost } from "./homelabModel";

export type HomelabHealthContextValue = {
  hosts: readonly HomelabHost[];
  hostProbes: Readonly<Record<string, HermesGatewayProbe>>;
  probingCluster: boolean;
  pollHomelab: () => Promise<void>;
};

const HomelabHealthContext = createContext<HomelabHealthContextValue | null>(null);

export function HomelabHealthProvider({ children }: { children: ReactNode }) {
  const desk = useDesk();
  const [hosts, setHosts] = useState<HomelabHost[]>(() => readHomelabHosts(localStorage));
  const [hostProbes, setHostProbes] = useState<Record<string, HermesGatewayProbe>>({});
  const [probingCluster, setProbingCluster] = useState(false);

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
      for (const [id, probe] of results) {
        next[id] = probe;
      }
      setHostProbes(next);
    } finally {
      setProbingCluster(false);
    }
  }, [desk]);

  useVisibilityPoll(() => {
    void pollHomelab();
  }, 60_000);

  const value = useMemo<HomelabHealthContextValue>(
    () => ({ hosts, hostProbes, probingCluster, pollHomelab }),
    [hosts, hostProbes, probingCluster, pollHomelab],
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
