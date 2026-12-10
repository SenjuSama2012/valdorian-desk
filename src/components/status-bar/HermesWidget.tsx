import { useCallback, useState, type DragEvent } from "react";
import { Radio, RefreshCw } from "lucide-react";
import { useNavigate } from "react-router";
import { readHomelabHosts, type HomelabHost } from "@/conclave/homelabModel";
import { useDesk, type HermesGatewayProbe } from "@/desk";
import { useLook, wornName } from "@/look";
import { useVisibilityPoll, type DropEdge, type StatusWidgetId } from "./statusBarModel";
import { WidgetPopover } from "./WidgetPopover";

export type SharedWidgetProps = {
  open: boolean;
  order: readonly StatusWidgetId[];
  barEl: HTMLElement | null;
  triggerEl: HTMLButtonElement | null;
  setTriggerRef: (el: HTMLButtonElement | null) => void;
  dropEdge: DropEdge | null;
  onToggle: () => void;
  onClose: () => void;
  onMove: (delta: -1 | 1) => void;
  onDragStart: (event: DragEvent<HTMLButtonElement>) => void;
  onDragOver: (event: DragEvent<HTMLButtonElement>) => void;
  onDrop: (event: DragEvent<HTMLButtonElement>) => void;
  onDragEnd: () => void;
};

export function HermesWidget({
  open,
  order,
  barEl,
  triggerEl,
  setTriggerRef,
  dropEdge,
  onToggle,
  onClose,
  onMove,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: SharedWidgetProps) {
  const desk = useDesk();
  const navigate = useNavigate();
  const { paint } = useLook();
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
  }, []);

  useVisibilityPoll(() => {
    void pollHomelab();
  }, 60_000);

  const total = hosts.length;
  const checked = hosts.filter((host) => hostProbes[host.id] !== undefined);
  const online = checked.filter((host) => hostProbes[host.id]?.ok === true).length;
  const dotClass =
    checked.length === 0
      ? "bg-muted-foreground/50"
      : online === total && total > 0
        ? "bg-emerald-500"
        : online > 0
          ? "bg-[var(--desk-warn)]"
          : "bg-destructive";
  const chatLabel = wornName("Chat", "chat", paint);

  return (
    <>
      <button
        ref={setTriggerRef}
        type="button"
        draggable
        data-drop-edge={dropEdge ?? undefined}
        className="desk-status-widget"
        aria-expanded={open}
        onClick={onToggle}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onDragEnd={onDragEnd}
      >
        <span className={`h-2 w-2 rounded-full ${dotClass}`} aria-hidden="true" />
        <Radio size={12} aria-hidden="true" />
        <span>{checked.length === 0 ? "Hermes" : `Hermes ${online}/${total}`}</span>
      </button>

      <WidgetPopover
        open={open}
        title="Hermes Gateway"
        widgetId="hermes"
        order={order}
        barEl={barEl}
        triggerEl={triggerEl}
        onMove={onMove}
        onClose={onClose}
      >
        <div className="space-y-2">
          <ul className="space-y-1">
            {hosts.map((host) => {
              const probe = hostProbes[host.id];
              return (
                <li
                  key={host.id}
                  className="flex items-center justify-between gap-2 rounded border border-border/60 bg-background/60 px-2 py-1"
                >
                  <span className="flex items-center gap-1.5 font-medium text-foreground">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        probe === undefined
                          ? "bg-muted-foreground/50"
                          : probe.ok
                            ? "bg-emerald-500"
                            : "bg-destructive"
                      }`}
                      aria-hidden="true"
                    />
                    {host.label}
                  </span>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {probe === undefined
                      ? "Checking…"
                      : probe.ok
                        ? `${probe.latency_ms}ms`
                        : "Offline"}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              disabled={probingCluster}
              className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 text-[11px] hover:bg-accent disabled:opacity-50"
              onClick={() => void pollHomelab()}
            >
              <RefreshCw
                size={10}
                className={probingCluster ? "animate-spin" : undefined}
                aria-hidden="true"
              />
              {probingCluster ? "Probing…" : "Re-probe"}
            </button>
            <button
              type="button"
              className="text-primary underline-offset-2 hover:underline"
              onClick={() => {
                onClose();
                void navigate("/chat");
              }}
            >
              Open {chatLabel} →
            </button>
          </div>
        </div>
      </WidgetPopover>
    </>
  );
}
