import type { ReactNode } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Radio,
  Trash2,
  XCircle,
} from "lucide-react";
import type { AgentSummary, HermesGatewayProbe } from "../desk";
import type { ReasoningEffort } from "../desk/types";
import { GatewayKeyHelper } from "./GatewayKeyHelper";
import {
  classifyProbeError,
  deriveAgentStatus,
  partitionGatewayDiscoveries,
  type AgentHealthStatus,
  type GatewayDiscoveryItem,
  type HomelabHost,
} from "./homelabModel";
import { MultiSlugImporter, type BatchSlugResult } from "./MultiSlugImporter";

const EFFORT_LABELS: Record<ReasoningEffort, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "XHigh",
};

function formatHostPort(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname;
  } catch {
    return rawUrl;
  }
}

function agentProfileRouteLabel(agent: AgentSummary): string {
  const slug = (agent.profile ?? "").trim();
  if (slug.length === 0 || slug.toLowerCase() === "default") {
    return "default";
  }
  return `/p/${slug}`;
}

export function agentStatusIndicator(status: AgentHealthStatus): {
  dotClass: string;
  label: string;
} {
  if (status === "online") {
    return { dotClass: "bg-emerald-500", label: "Gateway online" };
  }
  if (status === "auth") {
    return { dotClass: "bg-[var(--desk-warn)]", label: "Gateway needs API key" };
  }
  if (status === "offline") {
    return { dotClass: "bg-destructive", label: "Gateway offline" };
  }
  return { dotClass: "bg-muted-foreground/40", label: "Gateway not yet probed" };
}

export type AgentCardGridProps = {
  groupAgents: readonly AgentSummary[];
  hosts: readonly HomelabHost[];
  probes: Readonly<Record<string, HermesGatewayProbe>>;
  editingAgentId: number | null;
  reorderingAgents: boolean;
  onReorderAgent: (indexInGroup: number, direction: "up" | "down") => void;
  onToggleEditAgent: (agent: AgentSummary) => void;
  onRequestDeleteAgent: (agent: AgentSummary) => void;
  inlineEditor?: ReactNode;
};

export function AgentCardGrid({
  groupAgents,
  hosts,
  probes,
  editingAgentId,
  reorderingAgents,
  onReorderAgent,
  onToggleEditAgent,
  onRequestDeleteAgent,
  inlineEditor,
}: AgentCardGridProps) {
  if (groupAgents.length === 0) {
    return (
      <p className="rounded border border-dashed border-border/70 px-3 py-2 text-[11px] text-muted-foreground">
        No agents added from this gateway yet.
      </p>
    );
  }

  const hasEditingInGroup =
    editingAgentId !== null && groupAgents.some((agent) => agent.id === editingAgentId);

  return (
    <div className="space-y-2.5">
      <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {groupAgents.map((agent, indexInGroup) => {
          const health = deriveAgentStatus(agent, hosts, probes);
          const indicator = agentStatusIndicator(health);
          const isEditingThis = editingAgentId === agent.id;
          const modelLabel = agent.model?.trim() || "hermes-agent";
          const effortLabel = agent.reasoning_effort
            ? EFFORT_LABELS[agent.reasoning_effort]
            : null;
          const modelPillText = effortLabel ? `${modelLabel} · ${effortLabel}` : modelLabel;

          return (
            <li
              key={agent.id}
              className={`flex flex-col justify-between gap-2 rounded-[var(--desk-radius)] border p-2.5 transition-colors ${
                isEditingThis
                  ? "border-primary bg-accent/40"
                  : "border-border bg-card/80 hover:border-border/90"
              }`}
            >
              <div className="min-w-0 space-y-1.5">
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span
                      className={`inline-block h-2 w-2 shrink-0 rounded-full ${indicator.dotClass}`}
                      title={indicator.label}
                      aria-label={indicator.label}
                    />
                    <span className="truncate text-xs font-semibold text-foreground" title={agent.name}>
                      {agent.name}
                    </span>
                  </div>
                  <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                    {agentProfileRouteLabel(agent)}
                  </span>
                </div>

                <div
                  className="truncate rounded border border-border/70 bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                  title={modelPillText}
                >
                  {modelPillText}
                </div>
              </div>

              <div className="flex items-center justify-between gap-1 border-t border-border/50 pt-1.5">
                <button
                  type="button"
                  aria-label={`Edit ${agent.name}`}
                  aria-expanded={isEditingThis}
                  onClick={() => onToggleEditAgent(agent)}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                    isEditingThis
                      ? "border-primary bg-primary/15 text-foreground"
                      : "border-border bg-background text-foreground hover:border-primary hover:bg-accent"
                  }`}
                >
                  <Pencil size={10} aria-hidden="true" />
                  {isEditingThis ? "Close" : "Edit"}
                </button>

                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    aria-label={`Move ${agent.name} up`}
                    disabled={reorderingAgents || indexInGroup === 0}
                    onClick={() => onReorderAgent(indexInGroup, "up")}
                    className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
                  >
                    <ArrowUp size={11} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${agent.name} down`}
                    disabled={reorderingAgents || indexInGroup === groupAgents.length - 1}
                    onClick={() => onReorderAgent(indexInGroup, "down")}
                    className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
                  >
                    <ArrowDown size={11} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${agent.name}`}
                    onClick={() => onRequestDeleteAgent(agent)}
                    className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 size={11} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {hasEditingInGroup && inlineEditor ? <div>{inlineEditor}</div> : null}
    </div>
  );
}

export type GatewayAccordionCardProps = {
  host: HomelabHost;
  hostIndex: number;
  hostCount: number;
  hosts: readonly HomelabHost[];
  probes: Readonly<Record<string, HermesGatewayProbe>>;
  agents: readonly AgentSummary[];
  groupAgents: readonly AgentSummary[];
  isCollapsed: boolean;
  isProbing: boolean;
  isEditingGateway: boolean;
  showKeyEditor: boolean;
  savingKey: boolean;
  keyDraft: string;
  keyVisible: boolean;
  keyError: string | null;
  quickAddingKey: string | null;
  slugDraft: string;
  dismissedSlugs: readonly string[];
  batchRunning: boolean;
  batchResults: readonly BatchSlugResult[];
  copiedHandoffKey: string | null;
  editingAgentId: number | null;
  reorderingAgents: boolean;
  gatewayEditForm: ReactNode;
  inlineAgentEditor: ReactNode;
  onToggleCollapse: () => void;
  onMoveGateway: (direction: "up" | "down") => void;
  onEditGateway: () => void;
  onToggleKeyEditor: () => void;
  onProbeHost: () => void;
  onQuickAddCandidate: (item: GatewayDiscoveryItem) => void;
  onRequestRemoveHost: () => void;
  onKeyDraftChange: (value: string) => void;
  onToggleKeyVisible: () => void;
  onSaveKeyAndReprobe: () => void;
  onSlugDraftChange: (value: string) => void;
  onDismissSlug: (slug: string) => void;
  onAskAgentForSlugs: () => void;
  onRunBatch: (slugs: readonly string[]) => void;
  onRetrySlug: (slug: string) => void;
  onClearResults: () => void;
  onCopyStampHandoff: (slug: string) => void;
  onEditDuplicateAgent: (agentId: number) => void;
  onReorderAgent: (indexInGroup: number, direction: "up" | "down") => void;
  onToggleEditAgent: (agent: AgentSummary) => void;
  onRequestDeleteAgent: (agent: AgentSummary) => void;
};

export function GatewayAccordionCard({
  host,
  hostIndex,
  hostCount,
  hosts,
  probes,
  agents,
  groupAgents,
  isCollapsed,
  isProbing,
  isEditingGateway,
  showKeyEditor,
  savingKey,
  keyDraft,
  keyVisible,
  keyError,
  quickAddingKey,
  slugDraft,
  dismissedSlugs,
  batchRunning,
  batchResults,
  copiedHandoffKey,
  editingAgentId,
  reorderingAgents,
  gatewayEditForm,
  inlineAgentEditor,
  onToggleCollapse,
  onMoveGateway,
  onEditGateway,
  onToggleKeyEditor,
  onProbeHost,
  onQuickAddCandidate,
  onRequestRemoveHost,
  onKeyDraftChange,
  onToggleKeyVisible,
  onSaveKeyAndReprobe,
  onSlugDraftChange,
  onDismissSlug,
  onAskAgentForSlugs,
  onRunBatch,
  onRetrySlug,
  onClearResults,
  onCopyStampHandoff,
  onEditDuplicateAgent,
  onReorderAgent,
  onToggleEditAgent,
  onRequestDeleteAgent,
}: GatewayAccordionCardProps) {
  const probe = probes[host.id];
  const probeError = probe && !probe.ok ? classifyProbeError(probe) : null;
  const discovery = probe ? partitionGatewayDiscoveries(host, probe, agents) : null;
  const showKeySection = showKeyEditor || probeError?.kind === "auth";

  return (
    <section className="rounded-[var(--desk-radius)] border border-border bg-background/60">
      {/* Accordion Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
        <button
          type="button"
          aria-expanded={!isCollapsed}
          onClick={onToggleCollapse}
          className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left"
        >
          {isCollapsed ? (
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
          <span className="font-semibold text-foreground">{host.label}</span>
          <span className="truncate font-mono text-[11px] text-muted-foreground">
            {formatHostPort(host.hostUrl)}
          </span>

          {/* Status Badge */}
          {isProbing ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
              <Loader2 size={10} className="animate-spin" aria-hidden="true" />
              Checking…
            </span>
          ) : probe?.ok ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 size={10} aria-hidden="true" />
              Online · {probe.latency_ms}ms
            </span>
          ) : probeError?.kind === "auth" ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-[var(--desk-warn)]">
              <AlertTriangle size={10} aria-hidden="true" />
              Auth Required
            </span>
          ) : probe ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-[10px] font-medium text-destructive">
              <XCircle size={10} aria-hidden="true" />
              Offline
            </span>
          ) : (
            <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
              Unchecked
            </span>
          )}

          {/* Agent Count Badge */}
          <span className="rounded-full border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
            {groupAgents.length} {groupAgents.length === 1 ? "agent" : "agents"}
          </span>
        </button>

        {/* Gateway Reorder Buttons */}
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            aria-label={`Move gateway ${host.label} up`}
            disabled={hostIndex === 0}
            onClick={() => onMoveGateway("up")}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
          >
            <ArrowUp size={12} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={`Move gateway ${host.label} down`}
            disabled={hostIndex === hostCount - 1}
            onClick={() => onMoveGateway("down")}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
          >
            <ArrowDown size={12} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Expanded Gateway Body */}
      {!isCollapsed ? (
        <div className="space-y-3 border-t border-border/60 p-3">
          {/* Action Row */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-medium hover:border-primary hover:bg-accent"
              onClick={onEditGateway}
            >
              <Pencil size={11} aria-hidden="true" />
              Edit Gateway
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-medium hover:border-primary hover:bg-accent"
              onClick={onToggleKeyEditor}
            >
              <KeyRound size={11} aria-hidden="true" />
              {host.envPath ? "Update Key" : "Set Key"}
            </button>
            <button
              type="button"
              disabled={isProbing}
              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-medium hover:border-primary hover:bg-accent disabled:opacity-50"
              onClick={onProbeHost}
            >
              {isProbing ? (
                <Loader2 size={11} className="animate-spin" aria-hidden="true" />
              ) : (
                <Radio size={11} aria-hidden="true" />
              )}
              Re-probe
            </button>

            {probe?.ok && discovery?.defaultCandidate ? (
              <button
                type="button"
                disabled={quickAddingKey !== null}
                className="inline-flex items-center gap-1 rounded border border-primary/50 bg-primary/10 px-2 py-1 text-[11px] font-medium text-foreground hover:border-primary hover:bg-primary/20 disabled:opacity-50"
                onClick={() => {
                  if (discovery.defaultCandidate) {
                    onQuickAddCandidate(discovery.defaultCandidate);
                  }
                }}
              >
                <Plus size={11} aria-hidden="true" />
                Add Default Agent
              </button>
            ) : null}

            {probe?.ok &&
              discovery?.verifiedNotInDesk.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  disabled={quickAddingKey !== null}
                  className="inline-flex items-center gap-1 rounded border border-primary/40 bg-primary/10 px-2 py-1 font-mono text-[10px] font-medium text-foreground hover:border-primary disabled:opacity-50"
                  onClick={() => onQuickAddCandidate(item)}
                >
                  <Plus size={10} aria-hidden="true" />
                  Add {item.label}
                </button>
              ))}

            {!host.builtin ? (
              <button
                type="button"
                className="ml-auto inline-flex items-center gap-1 rounded border border-destructive/40 bg-destructive/10 px-2 py-1 text-[11px] font-medium text-destructive hover:bg-destructive/20"
                onClick={onRequestRemoveHost}
              >
                <Trash2 size={11} aria-hidden="true" />
                Remove Gateway
              </button>
            ) : null}
          </div>

          {/* Probe Error Guidance */}
          {probeError ? (
            <div
              className={`rounded border px-2.5 py-2 text-[11px] ${
                probeError.kind === "auth"
                  ? "border-amber-500/40 bg-amber-500/10 text-foreground"
                  : "border-destructive/40 bg-destructive/10 text-destructive"
              }`}
            >
              <p className="font-medium">{probeError.summary}</p>
              <p className="mt-0.5 text-[10px] text-muted-foreground">{probeError.hint}</p>
            </div>
          ) : null}

          {/* Inline Gateway Edit Form (inside this card) */}
          {isEditingGateway ? gatewayEditForm : null}

          {/* Inline API Key Section + Shared GatewayKeyHelper */}
          {showKeySection ? (
            <div className="space-y-2 rounded-[var(--desk-radius)] border border-border bg-card/70 p-2.5">
              <form
                className="flex flex-wrap items-center gap-1.5"
                onSubmit={(event) => {
                  event.preventDefault();
                  onSaveKeyAndReprobe();
                }}
              >
                <div className="relative flex min-w-[12rem] flex-1 items-center">
                  <input
                    type={keyVisible ? "text" : "password"}
                    value={keyDraft}
                    placeholder="Paste API_SERVER_KEY (or full export line)…"
                    aria-label={`API key for ${host.label}`}
                    autoComplete="off"
                    onChange={(event) => onKeyDraftChange(event.currentTarget.value)}
                    className="w-full rounded border border-border bg-background py-1 pl-2 pr-8 text-[11px] outline-none focus:border-primary"
                  />
                  <button
                    type="button"
                    aria-label={keyVisible ? "Hide API key" : "Show API key"}
                    onClick={onToggleKeyVisible}
                    className="absolute right-1.5 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    {keyVisible ? (
                      <EyeOff size={12} aria-hidden="true" />
                    ) : (
                      <Eye size={12} aria-hidden="true" />
                    )}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={savingKey}
                  className="shrink-0 rounded bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground disabled:opacity-50"
                >
                  {savingKey ? "Saving…" : "Save Key & Re-probe"}
                </button>
              </form>
              {keyError ? (
                <p role="alert" className="text-[10px] text-destructive">
                  {keyError}
                </p>
              ) : null}
              <GatewayKeyHelper label="Get Key" />
            </div>
          ) : null}

          {/* Inline Tolerant Multi-Slug Importer */}
          {probe?.ok ? (
            <MultiSlugImporter
              host={host}
              agents={agents}
              suggestedLocalSlugs={discovery?.suggestedLocalSlugs ?? []}
              slugDraft={slugDraft}
              dismissedSlugs={dismissedSlugs}
              batchRunning={batchRunning}
              batchResults={batchResults}
              copiedHandoffKey={copiedHandoffKey}
              onSlugDraftChange={onSlugDraftChange}
              onDismissSlug={onDismissSlug}
              onAskAgentForSlugs={onAskAgentForSlugs}
              onRunBatch={onRunBatch}
              onRetrySlug={onRetrySlug}
              onClearResults={onClearResults}
              onCopyStampHandoff={onCopyStampHandoff}
              onEditDuplicateAgent={onEditDuplicateAgent}
            />
          ) : null}

          {/* Gateway's Compact Agent Card Grid */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Agents on {host.label} ({groupAgents.length})
            </div>
            <AgentCardGrid
              groupAgents={groupAgents}
              hosts={hosts}
              probes={probes}
              editingAgentId={editingAgentId}
              reorderingAgents={reorderingAgents}
              onReorderAgent={onReorderAgent}
              onToggleEditAgent={onToggleEditAgent}
              onRequestDeleteAgent={onRequestDeleteAgent}
              inlineEditor={inlineAgentEditor}
            />
          </div>
        </div>
      ) : null}
    </section>
  );
}
