import { useEffect, useState } from "react";
import { HermesHomelabPanel } from "../conclave/HermesHomelabPanel";
import { useDesk, type AgentSummary } from "../desk";

export function HermesHomelabSection() {
  const desk = useDesk();
  const [agents, setAgents] = useState<AgentSummary[]>([]);

  useEffect(() => {
    let cancelled = false;
    void desk
      .listAgents()
      .then((rows) => {
        if (!cancelled) {
          setAgents(rows);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className="settings-block space-y-2">
      <h2>Hermes Homelab</h2>
      <p className="text-xs text-muted-foreground">
        Probe local or remote :8642 agent gateways and manage your Desk agents.
      </p>
      <div className="w-full max-w-6xl rounded-[var(--desk-radius)] border border-border bg-card p-5">
        <HermesHomelabPanel
          agents={agents}
          onAgentsChanged={(next) => setAgents(next)}
        />
      </div>
    </section>
  );
}
