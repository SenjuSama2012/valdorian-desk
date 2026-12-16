import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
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
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { ConfirmDialog } from "../ConfirmDialog";
import {
  errorMessage,
  useDesk,
  validateHermesGatewayUrl,
  type AgentSummary,
  type HermesGatewayProbe,
} from "../desk";
import { configureRemoteHermesGateway } from "../mcpSettings";
import { useOpenAgentDrawer } from "./deskScope";
import { GatewayKeyHelper } from "./GatewayKeyHelper";
import { useHomelabHealth } from "./homelabHealth";
import {
  buildAgentEndpoint,
  buildProfileStampHandoff,
  classifyProbeError,
  computeSwappedAgentOrder,
  deriveAgentStatus,
  formatHostPort,
  isValidProfileSlug,
  normalizeHostBase,
  parseDuplicateAgentError,
  partitionGatewayDiscoveries,
  sameGatewayOrigin,
  type AgentHealthStatus,
  type GatewayDiscoveryItem,
  type HomelabHost,
} from "./homelabModel";
import { formatEffortLabel } from "./ModelSwitcher";
import { MultiSlugImporter, type BatchSlugResult } from "./MultiSlugImporter";

function agentProfileRouteLabel(agent: AgentSummary): string {
  const slug = (agent.profile ?? "").trim();
  if (slug.length === 0 || slug.toLowerCase() === "default") {
    return "default";
  }
  return `/p/${slug}`;
}

function formatPrettyName(slug: string): string {
  const clean = slug.trim();
  if (clean.length === 0) return "Hermes Agent";
  return clean.charAt(0).toUpperCase() + clean.slice(1);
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

export type GatewayFeedback = {
  status?: string | null;
  error?: string | null;
};

export type GatewayFormProps = {
  mode: "add" | "edit";
  initialHost?: Pick<HomelabHost, "label" | "hostUrl" | "envPath">;
  onSubmit: (values: { label: string; hostUrl: string; envPath: string }) => void;
  onCancel: () => void;
};

export function GatewayForm({ mode, initialHost, onSubmit, onCancel }: GatewayFormProps) {
  const [label, setLabel] = useState(initialHost?.label ?? "");
  const [hostUrl, setHostUrl] = useState(initialHost?.hostUrl ?? "");
  const [envPath, setEnvPath] = useState(initialHost?.envPath ?? "");
  const [formError, setFormError] = useState<string | null>(null);

  function handleSubmit() {
    const cleanLabel = label.trim();
    const cleanBase = normalizeHostBase(hostUrl);
    if (cleanLabel.length === 0) {
      setFormError("Gateway name is required (e.g. Home or Optiplex).");
      return;
    }
    const validated = validateHermesGatewayUrl(cleanBase);
    if (!validated) {
      setFormError(
        "Enter a valid Hermes gateway URL with port :8642 (http:// or https://, no credentials or blocked addresses).",
      );
      return;
    }
    const canonicalBase = validated.replace(/\/p\/[^/]+\/v1$/, "").replace(/\/v1$/, "");
    setFormError(null);
    onSubmit({
      label: cleanLabel,
      hostUrl: canonicalBase,
      envPath: envPath.trim(),
    });
  }

  return (
    <form
      className="space-y-2 rounded-[var(--desk-radius)] border border-primary/40 bg-card p-3"
      onSubmit={(event) => {
        event.preventDefault();
        handleSubmit();
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold text-foreground">
          {mode === "edit" ? "Edit Hermes Gateway" : "Add Hermes Gateway"}
        </p>
        <button
          type="button"
          onClick={onCancel}
          className="text-[11px] text-muted-foreground hover:text-foreground"
        >
          Cancel
        </button>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-muted-foreground">Label</span>
          <input
            value={label}
            placeholder="Home or Optiplex"
            onChange={(event) => setLabel(event.currentTarget.value)}
            className="w-full rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary"
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-muted-foreground">Base URL (:8642)</span>
          <input
            value={hostUrl}
            placeholder="http://host:8642"
            onChange={(event) => setHostUrl(event.currentTarget.value)}
            className="w-full rounded border border-border bg-background px-2 py-1 font-mono text-xs outline-none focus:border-primary"
          />
        </label>
      </div>
      <p className="text-[10px] text-muted-foreground">
        Do not append <code className="font-mono">/v1</code>. One{" "}
        <code className="font-mono">API_SERVER_KEY</code> covers every agent that gateway serves.
      </p>
      <details className="text-[11px] text-muted-foreground">
        <summary className="cursor-pointer select-none hover:text-foreground">
          Advanced (optional env file path)
        </summary>
        <label className="mt-1.5 block space-y-1">
          <span className="block text-[10px] text-muted-foreground">Env file path</span>
          <input
            value={envPath}
            placeholder="peers/gateway.env"
            onChange={(event) => setEnvPath(event.currentTarget.value)}
            className="w-full rounded border border-border bg-background px-2 py-1 font-mono text-xs text-foreground outline-none focus:border-primary"
          />
        </label>
      </details>
      {formError ? (
        <p role="alert" className="text-[11px] text-destructive">
          {formError}
        </p>
      ) : null}
      <div className="flex justify-end gap-1.5">
        <button
          type="button"
          className="rounded border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:bg-accent"
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="submit"
          className="rounded bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground"
        >
          {mode === "edit" ? "Save Gateway" : "Add Gateway"}
        </button>
      </div>
    </form>
  );
}

export type AgentInlineEditorProps = {
  agent: AgentSummary | null;
  defaultHost?: HomelabHost | null;
  onSaved: (nextAgents: AgentSummary[], statusMessage: string) => void;
  onCancel: () => void;
  onSelectDuplicate?: (agentId: number) => void;
};

export function AgentInlineEditor({
  agent,
  defaultHost,
  onSaved,
  onCancel,
  onSelectDuplicate,
}: AgentInlineEditorProps) {
  const desk = useDesk();
  const isEdit = agent !== null;
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const [showAdvanced, setShowAdvanced] = useState(!isEdit);
  const [name, setName] = useState(agent?.name ?? "");
  const [role, setRole] = useState(agent?.role ?? "agent");
  const [profile, setProfile] = useState(agent?.profile ?? "");
  const [endpoint, setEndpoint] = useState(
    agent?.endpoint ??
      (defaultHost ? buildAgentEndpoint(defaultHost.hostUrl, "") : "http://127.0.0.1:8642/v1"),
  );
  const [model, setModel] = useState(agent?.model ?? "");
  const [envPath, setEnvPath] = useState(agent?.env_path ?? defaultHost?.envPath ?? "");
  const [apiKey, setApiKey] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [duplicateHit, setDuplicateHit] = useState<{ id: number; name: string } | null>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      nameInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      nameInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [agent?.id]);

  async function handleSave() {
    const cleanName = name.trim();
    const cleanRole = role.trim();
    const cleanEndpoint = endpoint.trim();
    if (cleanName.length === 0 || cleanRole.length === 0) {
      setFormError("Name and role are required.");
      return;
    }
    if (!cleanEndpoint.includes(":8642")) {
      setFormError("Endpoint URL must include :8642.");
      setShowAdvanced(true);
      return;
    }
    setSaving(true);
    setFormError(null);
    setDuplicateHit(null);
    try {
      const cleanEnv = envPath.trim().length > 0 ? envPath.trim() : null;
      const cleanKey = apiKey.trim().length > 0 ? apiKey.trim() : null;
      if (agent === null) {
        await desk.addAgent(
          cleanName,
          cleanRole,
          cleanEndpoint,
          model.trim(),
          profile.trim(),
          cleanEnv,
          cleanKey,
        );
      } else {
        await desk.updateAgent(
          agent.id,
          cleanName,
          cleanRole,
          cleanEndpoint,
          model.trim(),
          profile.trim(),
          cleanEnv,
          cleanKey,
        );
      }
      const next = await desk.listAgents();
      setApiKey("");
      setShowApiKey(false);
      onSaved(next, agent === null ? `Added ${cleanName}.` : `Updated ${cleanName}.`);
    } catch (err: unknown) {
      const dup = parseDuplicateAgentError(err);
      if (dup) {
        setDuplicateHit(dup);
        setFormError(
          `Already in Desk as "${dup.name || `Agent #${dup.id}`}". Edit the existing agent instead of creating a duplicate.`,
        );
      } else {
        setFormError(errorMessage(err));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="space-y-2.5 rounded-[var(--desk-radius)] border border-primary/40 bg-card p-3"
      onSubmit={(event) => {
        event.preventDefault();
        void handleSave();
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-foreground">
          {isEdit ? `Edit ${name || "Agent"}` : "Manual Add Agent"}
        </span>
        <button
          type="button"
          onClick={onCancel}
          className="text-[11px] text-muted-foreground hover:text-foreground"
        >
          Cancel
        </button>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-muted-foreground">Name</span>
          <input
            ref={nameInputRef}
            value={name}
            placeholder="Rimuru, Frey, Suiren…"
            onChange={(event) => setName(event.currentTarget.value)}
            className="w-full rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary"
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] text-muted-foreground">Role</span>
          <input
            value={role}
            placeholder="agent, homelab ops, calendar…"
            onChange={(event) => setRole(event.currentTarget.value)}
            className="w-full rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary"
          />
        </label>
      </div>

      <button
        type="button"
        aria-expanded={showAdvanced}
        className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
        onClick={() => setShowAdvanced((open) => !open)}
      >
        {showAdvanced ? (
          <ChevronDown size={12} aria-hidden="true" />
        ) : (
          <ChevronRight size={12} aria-hidden="true" />
        )}
        Advanced settings
        <span className="font-mono text-[10px] font-normal opacity-75">
          ({profile ? `/p/${profile}` : "/v1"} · {model || "default"})
        </span>
      </button>

      {showAdvanced ? (
        <div className="space-y-2 rounded border border-border/70 bg-background/60 p-2.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="block text-[11px] text-muted-foreground">
                Profile slug (optional)
              </span>
              <input
                value={profile}
                placeholder="frey"
                onChange={(event) => setProfile(event.currentTarget.value)}
                className="w-full rounded border border-border bg-card px-2 py-1 font-mono text-xs outline-none focus:border-primary"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[11px] text-muted-foreground">Model ID</span>
              <input
                value={model}
                placeholder="hermes-agent"
                onChange={(event) => setModel(event.currentTarget.value)}
                className="w-full rounded border border-border bg-card px-2 py-1 font-mono text-xs outline-none focus:border-primary"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="block text-[11px] text-muted-foreground">Endpoint URL (:8642)</span>
            <input
              value={endpoint}
              onChange={(event) => setEndpoint(event.currentTarget.value)}
              className="w-full rounded border border-border bg-card px-2 py-1 font-mono text-xs outline-none focus:border-primary"
            />
          </label>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="block text-[11px] text-muted-foreground">Env file (optional)</span>
              <input
                value={envPath}
                placeholder="peers/gateway.env"
                onChange={(event) => setEnvPath(event.currentTarget.value)}
                className="w-full rounded border border-border bg-card px-2 py-1 font-mono text-xs outline-none focus:border-primary"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[11px] text-muted-foreground">
                API Key (write-only)
              </span>
              <div className="relative flex items-center">
                <input
                  type={showApiKey ? "text" : "password"}
                  value={apiKey}
                  placeholder={envPath ? "Keep current key" : "Optional override"}
                  onChange={(event) => setApiKey(event.currentTarget.value)}
                  className="w-full rounded border border-border bg-card py-1 pl-2 pr-8 text-xs outline-none focus:border-primary"
                />
                <button
                  type="button"
                  aria-label={showApiKey ? "Hide API key" : "Show API key"}
                  onClick={() => setShowApiKey((v) => !v)}
                  className="absolute right-1.5 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  {showApiKey ? (
                    <EyeOff size={12} aria-hidden="true" />
                  ) : (
                    <Eye size={12} aria-hidden="true" />
                  )}
                </button>
              </div>
            </label>
          </div>
        </div>
      ) : null}

      {formError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive"
        >
          <span>{formError}</span>
          {duplicateHit && onSelectDuplicate ? (
            <button
              type="button"
              onClick={() => onSelectDuplicate(duplicateHit.id)}
              className="shrink-0 rounded border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-foreground hover:border-primary"
            >
              Edit existing
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="flex justify-end gap-1.5">
        <button
          type="button"
          onClick={onCancel}
          className="rounded border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:bg-accent"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className="rounded bg-primary px-3 py-1 text-[11px] font-medium text-primary-foreground disabled:opacity-50"
        >
          {saving ? "Saving…" : isEdit ? "Save Changes" : "Add Agent"}
        </button>
      </div>
    </form>
  );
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
            ? formatEffortLabel(agent.reasoning_effort)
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
                    <span
                      className="truncate text-xs font-semibold text-foreground"
                      title={agent.name}
                    >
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
  agents: readonly AgentSummary[];
  expanded: boolean;
  onToggleExpand: () => void;
  onAgentsChanged: (next: AgentSummary[], deletedId?: number) => void;
  onFeedback?: (feedback: GatewayFeedback) => void;
  initialEditAgentId?: number | null;
};

export function GatewayAccordionCard({
  host,
  agents,
  expanded,
  onToggleExpand,
  onAgentsChanged,
  onFeedback,
  initialEditAgentId,
}: GatewayAccordionCardProps) {
  const desk = useDesk();
  const openAgentDrawer = useOpenAgentDrawer();
  const cardId = useId();
  const {
    hosts,
    hostProbes,
    probingHostIds,
    updateHost,
    removeHost,
    reorderHosts,
    refreshHosts,
    setHostProbe,
    probeHost,
  } = useHomelabHealth();

  // Per-gateway transient UI state
  const [isEditingGateway, setIsEditingGateway] = useState(false);
  const [showKeyEditor, setShowKeyEditor] = useState(false);
  const [keyDraft, setKeyDraft] = useState("");
  const [keyVisible, setKeyVisible] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [quickAddingKey, setQuickAddingKey] = useState<string | null>(null);

  // Per-gateway MultiSlugImporter state
  const [slugDraft, setSlugDraft] = useState("");
  const [dismissedSlugs, setDismissedSlugs] = useState<string[]>([]);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchResults, setBatchResults] = useState<BatchSlugResult[]>([]);
  const [copiedHandoffKey, setCopiedHandoffKey] = useState<string | null>(null);

  // Per-gateway inline agent edit, reorder & confirmations
  const [editingAgentId, setEditingAgentId] = useState<number | null>(null);
  const [reorderingAgents, setReorderingAgents] = useState(false);
  const [confirmRemoveHost, setConfirmRemoveHost] = useState(false);
  const [confirmDeleteAgent, setConfirmDeleteAgent] = useState<AgentSummary | null>(null);

  const mountedRef = useRef(true);
  const batchRunTokenRef = useRef(0);
  const handledInitialEditRef = useRef<number | null>(null);
  const agentsRef = useRef(agents);
  agentsRef.current = agents;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      batchRunTokenRef.current += 1;
    };
  }, []);

  const groupAgents = useMemo(
    () => agents.filter((agent) => sameGatewayOrigin(agent.endpoint, host.hostUrl)),
    [agents, host.hostUrl],
  );

  useEffect(() => {
    if (initialEditAgentId === undefined || initialEditAgentId === null) {
      handledInitialEditRef.current = null;
      return;
    }
    if (handledInitialEditRef.current === initialEditAgentId) {
      return;
    }
    const found = groupAgents.find((agent) => agent.id === initialEditAgentId);
    if (found) {
      handledInitialEditRef.current = initialEditAgentId;
      setIsEditingGateway(false);
      setEditingAgentId(found.id);
    }
  }, [initialEditAgentId, groupAgents]);

  const closeInlineForms = useCallback(() => {
    setIsEditingGateway(false);
    setEditingAgentId(null);
  }, []);

  useDismissLayer(
    `gateway-card-inline-edit-${cardId}`,
    DISMISS_PRIORITY.boardOverlay,
    isEditingGateway || editingAgentId !== null,
    closeInlineForms,
  );

  const hostIndex = hosts.findIndex((candidate) => candidate.id === host.id);
  const hostCount = hosts.length;
  const probe = hostProbes[host.id];
  const isProbing = probingHostIds[host.id] === true;
  const probeError = probe && !probe.ok ? classifyProbeError(probe) : null;
  const discovery = probe ? partitionGatewayDiscoveries(host, probe, agents) : null;
  const showKeySection = showKeyEditor || probeError?.kind === "auth";
  const editingAgent =
    editingAgentId !== null
      ? groupAgents.find((agent) => agent.id === editingAgentId) ?? null
      : null;

  async function saveKeyAndReprobe() {
    const trimmed = keyDraft.trim();
    if (trimmed.length === 0) {
      setKeyError("Paste the gateway API_SERVER_KEY before saving.");
      return;
    }
    setSavingKey(true);
    setKeyError(null);
    onFeedback?.({ error: null });
    try {
      const result = await configureRemoteHermesGateway({
        desk,
        storage: localStorage,
        label: host.label,
        rawUrl: host.hostUrl,
        apiKey: trimmed,
        existingEnvPath: host.envPath,
        agentMode: "update-existing",
        existingAgents: agentsRef.current,
      });
      if (result.probe) {
        setHostProbe(host.id, result.probe);
      }
      if (!result.ok) {
        setKeyError(result.error);
        return;
      }
      setKeyDraft("");
      setKeyVisible(false);
      setShowKeyEditor(false);
      refreshHosts();
      const refreshed = await desk.listAgents();
      onAgentsChanged(refreshed);
      onFeedback?.({
        status: `Verified ${host.label} and updated API key across all agents on this gateway.`,
      });
    } catch (err: unknown) {
      setKeyError(errorMessage(err));
    } finally {
      setSavingKey(false);
    }
  }

  async function quickAddDiscoveredCandidate(item: GatewayDiscoveryItem) {
    const key = `${host.id}:${item.key}`;
    if (quickAddingKey !== null) {
      return;
    }
    setQuickAddingKey(key);
    onFeedback?.({ error: null, status: null });
    try {
      const prettyName = item.kind === "profile" ? formatPrettyName(item.label) : host.label;
      await desk.addAgent(
        prettyName,
        "agent",
        item.endpoint,
        item.model,
        item.profile,
        item.envPath.trim().length > 0 ? item.envPath.trim() : null,
        null,
      );
      const refreshed = await desk.listAgents();
      onAgentsChanged(refreshed);
      onFeedback?.({ status: `Added ${prettyName} from ${host.label}.` });
    } catch (err: unknown) {
      const dup = parseDuplicateAgentError(err);
      if (dup) {
        onFeedback?.({ status: `${dup.name || "That agent"} is already in Valdorian Desk.` });
        if (groupAgents.some((a) => a.id === dup.id)) {
          setIsEditingGateway(false);
          setEditingAgentId(dup.id);
        }
      } else {
        onFeedback?.({ error: errorMessage(err) });
      }
    } finally {
      setQuickAddingKey(null);
    }
  }

  async function probeAndAddSingleSlug(slug: string): Promise<BatchSlugResult> {
    const hostEnvPath = host.envPath.trim();
    const envArg = hostEnvPath.length > 0 ? hostEnvPath : null;
    try {
      const res = await desk.probeHermesProfile(host.hostUrl, slug, envArg);
      if (!res.ok) {
        if (res.error_code === "profile_key_unset") {
          return {
            slug,
            status: "profile_key_unset",
            detail:
              res.error ??
              "Gateway root accepted your key, but this named profile has no matching API_SERVER_KEY stamped yet.",
          };
        }
        return {
          slug,
          status: "error",
          detail: res.error ?? "Could not verify that profile on this gateway.",
        };
      }
      const verifiedModel = res.model?.trim() || res.slug;
      const prettyName = formatPrettyName(res.slug);
      try {
        await desk.addAgent(
          prettyName,
          "agent",
          res.endpoint,
          verifiedModel,
          res.slug,
          envArg,
          null,
        );
        return {
          slug: res.slug,
          status: "added",
          model: verifiedModel,
        };
      } catch (addErr: unknown) {
        const dup = parseDuplicateAgentError(addErr);
        if (dup) {
          return {
            slug: res.slug,
            status: "duplicate",
            duplicateAgentId: dup.id,
            duplicateAgentName: dup.name,
          };
        }
        return {
          slug: res.slug,
          status: "error",
          detail: errorMessage(addErr),
        };
      }
    } catch (err: unknown) {
      return {
        slug,
        status: "error",
        detail: errorMessage(err),
      };
    }
  }

  async function runVerifyAndAddBatch(slugsToRun: readonly string[]) {
    if (batchRunning || slugsToRun.length === 0) {
      return;
    }
    const token = batchRunTokenRef.current + 1;
    batchRunTokenRef.current = token;

    setBatchRunning(true);
    onFeedback?.({ error: null });
    setBatchResults(slugsToRun.map((slug) => ({ slug, status: "pending" })));
    setSlugDraft("");
    setDismissedSlugs([]);

    let addedAny = false;
    try {
      for (let i = 0; i < slugsToRun.length; i += 1) {
        if (!mountedRef.current || batchRunTokenRef.current !== token) {
          return;
        }
        const slug = slugsToRun[i];
        if (!slug) {
          continue;
        }
        setBatchResults((current) =>
          current.map((row, idx) => (idx === i ? { ...row, status: "probing" } : row)),
        );

        const outcome = await probeAndAddSingleSlug(slug);
        if (!mountedRef.current || batchRunTokenRef.current !== token) {
          return;
        }
        if (outcome.status === "added") {
          addedAny = true;
        }
        setBatchResults((current) => current.map((row, idx) => (idx === i ? outcome : row)));
      }

      if (addedAny && mountedRef.current) {
        const refreshed = await desk.listAgents();
        if (mountedRef.current) {
          onAgentsChanged(refreshed);
        }
      }
    } finally {
      if (mountedRef.current && batchRunTokenRef.current === token) {
        setBatchRunning(false);
      }
    }
  }

  async function retryBatchSlug(slug: string) {
    if (batchRunning) {
      return;
    }
    const token = batchRunTokenRef.current + 1;
    batchRunTokenRef.current = token;
    setBatchRunning(true);
    setBatchResults((current) =>
      current.map((row) =>
        row.slug.toLowerCase() === slug.toLowerCase()
          ? { ...row, status: "probing", detail: undefined }
          : row,
      ),
    );
    try {
      const outcome = await probeAndAddSingleSlug(slug);
      if (!mountedRef.current || batchRunTokenRef.current !== token) {
        return;
      }
      setBatchResults((current) =>
        current.map((row) => (row.slug.toLowerCase() === slug.toLowerCase() ? outcome : row)),
      );
      if (outcome.status === "added") {
        const refreshed = await desk.listAgents();
        if (mountedRef.current) {
          onAgentsChanged(refreshed);
        }
      }
    } finally {
      if (mountedRef.current && batchRunTokenRef.current === token) {
        setBatchRunning(false);
      }
    }
  }

  async function copyStampHandoff(slug: string) {
    if (!isValidProfileSlug(slug)) {
      return;
    }
    const key = `${host.id}:${slug.toLowerCase()}`;
    try {
      const handoff = buildProfileStampHandoff(slug);
      await navigator.clipboard.writeText(handoff);
      setCopiedHandoffKey(key);
      window.setTimeout(() => {
        setCopiedHandoffKey((current) => (current === key ? null : current));
      }, 2200);
    } catch {
      onFeedback?.({ error: "Could not access clipboard to copy stamp handoff." });
    }
  }

  function askGatewayAgentForSlugs() {
    const gatewayAgent =
      agents.find(
        (agent) =>
          agent.endpoint !== null &&
          sameGatewayOrigin(agent.endpoint, host.hostUrl) &&
          (!agent.profile || agent.profile.trim().length === 0),
      ) ??
      agents.find(
        (agent) => agent.endpoint !== null && sameGatewayOrigin(agent.endpoint, host.hostUrl),
      );
    const prompt = [
      "List every named Hermes profile slug currently serving on port 8642 on this host (exclude `default`).",
      "Format your reply as:",
      "1. One short line: Copy this line and paste it into the gateway's Verify & Add box:",
      "2. A single fenced code block (```text) containing ONLY the comma-separated slugs on one line (for example: slug1, slug2, slug3).",
    ].join("\n");
    openAgentDrawer(
      prompt,
      gatewayAgent ? { preferredAgentName: gatewayAgent.name } : undefined,
    );
  }

  async function reorderAgentInGroup(indexInGroup: number, direction: "up" | "down") {
    if (reorderingAgents) {
      return;
    }
    const orderedIds = computeSwappedAgentOrder(agents, groupAgents, indexInGroup, direction);
    if (!orderedIds) {
      return;
    }
    setReorderingAgents(true);
    onFeedback?.({ error: null });
    try {
      const updated = await desk.reorderAgents(orderedIds);
      onAgentsChanged(updated);
    } catch (err: unknown) {
      onFeedback?.({ error: errorMessage(err) });
    } finally {
      setReorderingAgents(false);
    }
  }

  async function confirmRemoveAgent(agent: AgentSummary) {
    setConfirmDeleteAgent(null);
    onFeedback?.({ error: null });
    try {
      await desk.deleteAgent(agent.id);
      const next = await desk.listAgents();
      if (editingAgentId === agent.id) {
        setEditingAgentId(null);
      }
      onAgentsChanged(next, agent.id);
      onFeedback?.({ status: `Removed ${agent.name}.` });
    } catch (err: unknown) {
      onFeedback?.({ error: errorMessage(err) });
    }
  }

  function handleConfirmRemoveGateway() {
    setConfirmRemoveHost(false);
    removeHost(host.id);
    onFeedback?.({
      status: `Removed gateway ${host.label}. Any existing agents remain available under Other / Unmatched Gateways.`,
    });
  }

  return (
    <section className="rounded-[var(--desk-radius)] border border-border bg-background/60">
      {/* Accordion Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={onToggleExpand}
          className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left"
        >
          {expanded ? (
            <ChevronDown
              size={14}
              className="shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          ) : (
            <ChevronRight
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
            disabled={hostIndex <= 0}
            onClick={() => {
              if (hostIndex > 0) {
                reorderHosts(hostIndex, "up");
              }
            }}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
          >
            <ArrowUp size={12} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={`Move gateway ${host.label} down`}
            disabled={hostIndex < 0 || hostIndex >= hostCount - 1}
            onClick={() => {
              if (hostIndex >= 0 && hostIndex < hostCount - 1) {
                reorderHosts(hostIndex, "down");
              }
            }}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
          >
            <ArrowDown size={12} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Expanded Gateway Body */}
      {expanded ? (
        <div className="space-y-3 border-t border-border/60 p-3">
          {/* Action Row */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-medium hover:border-primary hover:bg-accent"
              onClick={() => {
                setEditingAgentId(null);
                setIsEditingGateway((open) => !open);
              }}
            >
              <Pencil size={11} aria-hidden="true" />
              Edit Gateway
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-medium hover:border-primary hover:bg-accent"
              onClick={() => setShowKeyEditor((open) => !open)}
            >
              <KeyRound size={11} aria-hidden="true" />
              {host.envPath ? "Update Key" : "Set Key"}
            </button>
            <button
              type="button"
              disabled={isProbing}
              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-medium hover:border-primary hover:bg-accent disabled:opacity-50"
              onClick={() => {
                onFeedback?.({ error: null });
                void probeHost(host);
              }}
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
                    void quickAddDiscoveredCandidate(discovery.defaultCandidate);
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
                  onClick={() => void quickAddDiscoveredCandidate(item)}
                >
                  <Plus size={10} aria-hidden="true" />
                  Add {item.label}
                </button>
              ))}

            {!host.builtin ? (
              <button
                type="button"
                className="ml-auto inline-flex items-center gap-1 rounded border border-destructive/40 bg-destructive/10 px-2 py-1 text-[11px] font-medium text-destructive hover:bg-destructive/20"
                onClick={() => setConfirmRemoveHost(true)}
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
          {isEditingGateway ? (
            <GatewayForm
              mode="edit"
              initialHost={host}
              onCancel={() => setIsEditingGateway(false)}
              onSubmit={(values) => {
                const updated = updateHost(host.id, values);
                setIsEditingGateway(false);
                if (updated) {
                  onFeedback?.({ status: `Updated gateway ${updated.label}.` });
                  void probeHost(updated);
                }
              }}
            />
          ) : null}

          {/* Inline API Key Section + Shared GatewayKeyHelper */}
          {showKeySection ? (
            <div className="space-y-2 rounded-[var(--desk-radius)] border border-border bg-card/70 p-2.5">
              <form
                className="flex flex-wrap items-center gap-1.5"
                onSubmit={(event) => {
                  event.preventDefault();
                  void saveKeyAndReprobe();
                }}
              >
                <div className="relative flex min-w-[12rem] flex-1 items-center">
                  <input
                    type={keyVisible ? "text" : "password"}
                    value={keyDraft}
                    placeholder="Paste API_SERVER_KEY (or full export line)…"
                    aria-label={`API key for ${host.label}`}
                    autoComplete="off"
                    onChange={(event) => setKeyDraft(event.currentTarget.value)}
                    className="w-full rounded border border-border bg-background py-1 pl-2 pr-8 text-[11px] outline-none focus:border-primary"
                  />
                  <button
                    type="button"
                    aria-label={keyVisible ? "Hide API key" : "Show API key"}
                    onClick={() => setKeyVisible((v) => !v)}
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
              onSlugDraftChange={(val) => {
                setSlugDraft(val);
                setDismissedSlugs([]);
              }}
              onDismissSlug={(slug) => setDismissedSlugs((current) => [...current, slug])}
              onAskAgentForSlugs={askGatewayAgentForSlugs}
              onRunBatch={(slugs) => void runVerifyAndAddBatch(slugs)}
              onRetrySlug={(slug) => void retryBatchSlug(slug)}
              onClearResults={() => setBatchResults([])}
              onCopyStampHandoff={(slug) => void copyStampHandoff(slug)}
              onEditDuplicateAgent={(agentId) => {
                if (groupAgents.some((a) => a.id === agentId)) {
                  setIsEditingGateway(false);
                  setEditingAgentId(agentId);
                }
              }}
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
              probes={hostProbes}
              editingAgentId={editingAgentId}
              reorderingAgents={reorderingAgents}
              onReorderAgent={(indexInGroup, direction) =>
                void reorderAgentInGroup(indexInGroup, direction)
              }
              onToggleEditAgent={(agent) => {
                setIsEditingGateway(false);
                setEditingAgentId((current) => (current === agent.id ? null : agent.id));
              }}
              onRequestDeleteAgent={(agent) => setConfirmDeleteAgent(agent)}
              inlineEditor={
                editingAgent ? (
                  <AgentInlineEditor
                    key={editingAgent.id}
                    agent={editingAgent}
                    defaultHost={host}
                    onCancel={() => setEditingAgentId(null)}
                    onSelectDuplicate={(agentId) => {
                      if (groupAgents.some((a) => a.id === agentId)) {
                        setEditingAgentId(agentId);
                      }
                    }}
                    onSaved={(next, statusMessage) => {
                      setEditingAgentId(null);
                      onAgentsChanged(next);
                      onFeedback?.({ status: statusMessage });
                    }}
                  />
                ) : null
              }
            />
          </div>
        </div>
      ) : null}

      {/* Portaled ConfirmDialog for Agent Removal */}
      {confirmDeleteAgent ? (
        <ConfirmDialog
          title={`Remove ${confirmDeleteAgent.name}?`}
          body="This removes the agent from Valdorian Desk and any Conclave seats it occupies."
          confirmLabel="Remove agent"
          onCancel={() => setConfirmDeleteAgent(null)}
          onConfirm={() => void confirmRemoveAgent(confirmDeleteAgent)}
        />
      ) : null}

      {/* Portaled ConfirmDialog for Custom Gateway Removal */}
      {confirmRemoveHost ? (
        <ConfirmDialog
          title={`Remove gateway ${host.label}?`}
          body="This removes the saved gateway entry from this list. Existing agents on this host will remain intact under Other / Unmatched Gateways."
          confirmLabel="Remove gateway"
          onCancel={() => setConfirmRemoveHost(false)}
          onConfirm={handleConfirmRemoveGateway}
        />
      ) : null}
    </section>
  );
}
