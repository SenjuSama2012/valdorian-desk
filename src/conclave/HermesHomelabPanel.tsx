import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Plug, Plus, Server } from "lucide-react";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { ConfirmDialog } from "../ConfirmDialog";
import { errorMessage, useDesk, type AgentSummary } from "../desk";
import { setGatewayCollapsed, useRoomUiState } from "../desk/roomUiState";
import {
  AgentCardGrid,
  AgentInlineEditor,
  GatewayAccordionCard,
  GatewayForm,
  type GatewayFeedback,
} from "./GatewayAccordionCard";
import { useHomelabHealth } from "./homelabHealth";
import {
  computeSwappedAgentOrder,
  sameGatewayOrigin,
  type HomelabHost,
} from "./homelabModel";

const UNMATCHED_GATEWAY_ID = "__unmatched__";

function findGatewayIdForAgent(agent: AgentSummary, hosts: readonly HomelabHost[]): string {
  const match = hosts.find((host) => sameGatewayOrigin(agent.endpoint, host.hostUrl));
  return match ? match.id : UNMATCHED_GATEWAY_ID;
}

export function HermesHomelabPanel({
  agents,
  initialEditAgentId,
  onAgentsChanged,
}: {
  agents: AgentSummary[];
  initialEditAgentId?: number | null;
  onAgentsChanged: (next: AgentSummary[], deletedId?: number) => void;
}) {
  const desk = useDesk();
  const panelId = useId();
  const { state: uiState, toggleGateway } = useRoomUiState();
  const { hosts, hostProbes, addHost, probeHost, probeAllHosts } = useHomelabHealth();

  // Top-bar Add Gateway & Manual Add Agent state
  const [addingHost, setAddingHost] = useState(false);
  const [manualAddOpen, setManualAddOpen] = useState(false);
  const [requestedEditAgentId, setRequestedEditAgentId] = useState<number | null>(null);

  // Unmatched gateways inline edit / reorder / delete state
  const [editingUnmatchedAgentId, setEditingUnmatchedAgentId] = useState<number | null>(null);
  const [reorderingUnmatched, setReorderingUnmatched] = useState(false);
  const [confirmDeleteUnmatchedAgent, setConfirmDeleteUnmatchedAgent] =
    useState<AgentSummary | null>(null);

  // Panel-level feedback banners
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const handledInitialEditRef = useRef<number | null>(null);

  // Refresh probes across all gateways when panel opens
  useEffect(() => {
    void probeAllHosts();
  }, [probeAllHosts]);

  const cancelPanelForms = useCallback(() => {
    setAddingHost(false);
    setManualAddOpen(false);
    setEditingUnmatchedAgentId(null);
  }, []);

  const hasActivePanelForm =
    addingHost || manualAddOpen || editingUnmatchedAgentId !== null;

  useDismissLayer(
    `hermes-homelab-inline-edit-${panelId}`,
    DISMISS_PRIORITY.boardOverlay,
    hasActivePanelForm,
    cancelPanelForms,
  );

  // Partition unmatched agents (agents whose origin does not match any saved gateway)
  const unmatchedAgents = useMemo(
    () =>
      agents.filter(
        (agent) => !hosts.some((host) => sameGatewayOrigin(agent.endpoint, host.hostUrl)),
      ),
    [agents, hosts],
  );

  useEffect(() => {
    if (initialEditAgentId === undefined || initialEditAgentId === null) {
      handledInitialEditRef.current = null;
      return;
    }
    if (handledInitialEditRef.current === initialEditAgentId) {
      return;
    }
    const found = agents.find((agent) => agent.id === initialEditAgentId);
    if (found) {
      handledInitialEditRef.current = initialEditAgentId;
      const targetGatewayId = findGatewayIdForAgent(found, hosts);
      setGatewayCollapsed(targetGatewayId, false);
      setManualAddOpen(false);
      setAddingHost(false);
      if (targetGatewayId === UNMATCHED_GATEWAY_ID) {
        setEditingUnmatchedAgentId(found.id);
      }
    }
  }, [initialEditAgentId, agents, hosts]);

  const handleFeedback = useCallback((feedback: GatewayFeedback) => {
    if (feedback.status !== undefined) {
      setStatusNote(feedback.status);
    }
    if (feedback.error !== undefined) {
      setGlobalError(feedback.error);
    }
  }, []);

  async function reorderUnmatchedAgent(indexInGroup: number, direction: "up" | "down") {
    if (reorderingUnmatched) {
      return;
    }
    const orderedIds = computeSwappedAgentOrder(agents, unmatchedAgents, indexInGroup, direction);
    if (!orderedIds) {
      return;
    }
    setReorderingUnmatched(true);
    setGlobalError(null);
    try {
      const updated = await desk.reorderAgents(orderedIds);
      onAgentsChanged(updated);
    } catch (err: unknown) {
      setGlobalError(errorMessage(err));
    } finally {
      setReorderingUnmatched(false);
    }
  }

  async function confirmRemoveUnmatchedAgent(agent: AgentSummary) {
    setConfirmDeleteUnmatchedAgent(null);
    setGlobalError(null);
    try {
      await desk.deleteAgent(agent.id);
      const next = await desk.listAgents();
      if (editingUnmatchedAgentId === agent.id) {
        setEditingUnmatchedAgentId(null);
      }
      onAgentsChanged(next, agent.id);
      setStatusNote(`Removed ${agent.name}.`);
    } catch (err: unknown) {
      setGlobalError(errorMessage(err));
    }
  }

  function navigateToMcpSettings() {
    window.dispatchEvent(
      new CustomEvent("valdorian:navigate", { detail: { route: "/settings?section=mcp" } }),
    );
  }

  const anyGatewayOnline = hosts.some((host) => hostProbes[host.id]?.ok === true);
  const hasAgents = agents.length > 0;
  const editingUnmatchedAgent =
    editingUnmatchedAgentId !== null
      ? unmatchedAgents.find((agent) => agent.id === editingUnmatchedAgentId) ?? null
      : null;

  return (
    <div className="space-y-4 text-xs text-foreground">
      {/* 3-Step Guided Banner */}
      <nav
        aria-label="Hermes setup guide"
        className="flex flex-wrap items-center gap-2 rounded-[var(--desk-radius)] border border-border bg-muted/30 px-3 py-2 text-[11px]"
      >
        <span
          className={`inline-flex items-center gap-1.5 font-medium ${
            anyGatewayOnline ? "text-emerald-600 dark:text-emerald-400" : "text-foreground"
          }`}
        >
          <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-current text-[10px]">
            1
          </span>
          Connect Gateway
        </span>
        <ChevronRight size={12} className="text-muted-foreground" aria-hidden="true" />
        <span
          className={`inline-flex items-center gap-1.5 font-medium ${
            hasAgents ? "text-emerald-600 dark:text-emerald-400" : "text-foreground"
          }`}
        >
          <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-current text-[10px]">
            2
          </span>
          Add Agents
        </span>
        <ChevronRight size={12} className="text-muted-foreground" aria-hidden="true" />
        <button
          type="button"
          onClick={navigateToMcpSettings}
          className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
        >
          <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-current text-[10px]">
            3
          </span>
          <Plug size={11} aria-hidden="true" />
          Wire Desk MCP
        </button>
      </nav>

      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          <Server size={13} strokeWidth={1.5} aria-hidden="true" />
          Hermes Gateways ({hosts.length}) · Agents ({agents.length})
        </h3>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded border border-border bg-card px-2.5 py-1 text-[11px] font-medium hover:border-primary hover:bg-accent"
            onClick={() => {
              setManualAddOpen(false);
              setEditingUnmatchedAgentId(null);
              setAddingHost((open) => !open);
            }}
          >
            <Plus size={12} aria-hidden="true" />
            Add Gateway
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-muted-foreground hover:border-primary hover:bg-accent hover:text-foreground"
            onClick={() => {
              setAddingHost(false);
              setEditingUnmatchedAgentId(null);
              setManualAddOpen((open) => !open);
            }}
          >
            <Plus size={12} aria-hidden="true" />
            Manual Add Agent
          </button>
        </div>
      </div>

      {globalError ? (
        <p
          role="alert"
          className="rounded border border-destructive/40 bg-destructive/10 px-3 py-2 text-[11px] text-destructive"
        >
          {globalError}
        </p>
      ) : null}
      {statusNote ? (
        <p
          role="status"
          className="rounded border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-foreground"
        >
          {statusNote}
        </p>
      ) : null}

      {addingHost ? (
        <GatewayForm
          mode="add"
          onCancel={() => setAddingHost(false)}
          onSubmit={(values) => {
            const saved = addHost(values);
            setGatewayCollapsed(saved.id, false);
            setAddingHost(false);
            setStatusNote(`Added gateway ${saved.label}.`);
            void probeHost(saved);
          }}
        />
      ) : null}

      {manualAddOpen ? (
        <AgentInlineEditor
          agent={null}
          defaultHost={hosts[0] ?? null}
          onCancel={() => setManualAddOpen(false)}
          onSelectDuplicate={(agentId) => {
            const found = agents.find((a) => a.id === agentId);
            if (!found) {
              return;
            }
            setManualAddOpen(false);
            const targetGatewayId = findGatewayIdForAgent(found, hosts);
            setGatewayCollapsed(targetGatewayId, false);
            if (targetGatewayId === UNMATCHED_GATEWAY_ID) {
              setEditingUnmatchedAgentId(found.id);
            } else {
              setRequestedEditAgentId(found.id);
            }
          }}
          onSaved={(next, statusMessage) => {
            setManualAddOpen(false);
            onAgentsChanged(next);
            setStatusNote(statusMessage);
          }}
        />
      ) : null}

      {/* Single-Column Vertical Stack of Collapsible Gateway Accordions */}
      <div className="space-y-3">
        {hosts.map((host) => (
          <GatewayAccordionCard
            key={host.id}
            host={host}
            agents={agents}
            expanded={uiState.collapsedGateways[host.id] !== true}
            onToggleExpand={() => toggleGateway(host.id)}
            onAgentsChanged={onAgentsChanged}
            onFeedback={handleFeedback}
            initialEditAgentId={requestedEditAgentId ?? initialEditAgentId}
          />
        ))}

        {/* Other / Unmatched Gateways Accordion */}
        {unmatchedAgents.length > 0 ? (
          <section className="rounded-[var(--desk-radius)] border border-border bg-background/60">
            <div className="flex items-center justify-between gap-2 px-3 py-2.5">
              <button
                type="button"
                aria-expanded={uiState.collapsedGateways[UNMATCHED_GATEWAY_ID] !== true}
                onClick={() => toggleGateway(UNMATCHED_GATEWAY_ID)}
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                {uiState.collapsedGateways[UNMATCHED_GATEWAY_ID] === true ? (
                  <ChevronRight
                    size={14}
                    className="shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                ) : (
                  <ChevronDown
                    size={14}
                    className="shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                )}
                <span className="font-semibold text-foreground">
                  Other / Unmatched Gateways
                </span>
                <span className="rounded-full border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                  {unmatchedAgents.length}{" "}
                  {unmatchedAgents.length === 1 ? "agent" : "agents"}
                </span>
              </button>
            </div>
            {uiState.collapsedGateways[UNMATCHED_GATEWAY_ID] !== true ? (
              <div className="border-t border-border/60 p-3">
                <AgentCardGrid
                  groupAgents={unmatchedAgents}
                  hosts={hosts}
                  probes={hostProbes}
                  editingAgentId={editingUnmatchedAgentId}
                  reorderingAgents={reorderingUnmatched}
                  onReorderAgent={(indexInGroup, direction) =>
                    void reorderUnmatchedAgent(indexInGroup, direction)
                  }
                  onToggleEditAgent={(agent) => {
                    setAddingHost(false);
                    setManualAddOpen(false);
                    setEditingUnmatchedAgentId((current) =>
                      current === agent.id ? null : agent.id,
                    );
                  }}
                  onRequestDeleteAgent={(agent) => setConfirmDeleteUnmatchedAgent(agent)}
                  inlineEditor={
                    editingUnmatchedAgent ? (
                      <AgentInlineEditor
                        key={editingUnmatchedAgent.id}
                        agent={editingUnmatchedAgent}
                        onCancel={() => setEditingUnmatchedAgentId(null)}
                        onSelectDuplicate={(agentId) => {
                          if (unmatchedAgents.some((a) => a.id === agentId)) {
                            setEditingUnmatchedAgentId(agentId);
                          }
                        }}
                        onSaved={(next, statusMessage) => {
                          setEditingUnmatchedAgentId(null);
                          onAgentsChanged(next);
                          setStatusNote(statusMessage);
                        }}
                      />
                    ) : null
                  }
                />
              </div>
            ) : null}
          </section>
        ) : null}
      </div>

      {/* Portaled ConfirmDialog for Unmatched Agent Removal */}
      {confirmDeleteUnmatchedAgent ? (
        <ConfirmDialog
          title={`Remove ${confirmDeleteUnmatchedAgent.name}?`}
          body="This removes the agent from Valdorian Desk and any Conclave seats it occupies."
          confirmLabel="Remove agent"
          onCancel={() => setConfirmDeleteUnmatchedAgent(null)}
          onConfirm={() => void confirmRemoveUnmatchedAgent(confirmDeleteUnmatchedAgent)}
        />
      ) : null}
    </div>
  );
}
