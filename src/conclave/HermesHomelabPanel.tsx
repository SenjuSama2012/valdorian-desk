import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  MessageSquare,
  Pencil,
  Plug,
  Plus,
  Radio,
  RotateCw,
  Server,
  Trash2,
  X,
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
import type { ReasoningEffort } from "../desk/types";
import { setGatewayCollapsed, useRoomUiState } from "../desk/roomUiState";
import { configureRemoteHermesGateway } from "../mcpSettings";
import { useOpenAgentDrawer } from "./deskScope";
import { GatewayKeyHelper } from "./GatewayKeyHelper";
import {
  buildAgentEndpoint,
  buildProfileStampHandoff,
  classifyProbeError,
  computeSwappedAgentOrder,
  deriveAgentStatus,
  isValidProfileSlug,
  normalizeHostBase,
  parseDuplicateAgentError,
  parseProfileSlugsDetailed,
  partitionGatewayDiscoveries,
  readHomelabHosts,
  reorderHomelabHosts,
  sameGatewayOrigin,
  writeHomelabHosts,
  type AgentHealthStatus,
  type GatewayDiscoveryItem,
  type HomelabHost,
} from "./homelabModel";

const UNMATCHED_GATEWAY_ID = "__unmatched__";

type BatchSlugStatus =
  | "pending"
  | "probing"
  | "added"
  | "profile_key_unset"
  | "duplicate"
  | "error";

type BatchSlugResult = {
  slug: string;
  status: BatchSlugStatus;
  detail?: string;
  model?: string;
  duplicateAgentId?: number;
  duplicateAgentName?: string;
};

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

function agentStatusIndicator(status: AgentHealthStatus): {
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

function findGatewayIdForAgent(agent: AgentSummary, hosts: readonly HomelabHost[]): string {
  const match = hosts.find((host) => sameGatewayOrigin(agent.endpoint, host.hostUrl));
  return match ? match.id : UNMATCHED_GATEWAY_ID;
}

function isSlugAlreadyInDesk(
  host: HomelabHost,
  slug: string,
  agents: readonly AgentSummary[],
): AgentSummary | undefined {
  const targetSlug = slug.trim().toLowerCase();
  const targetEndpoint = buildAgentEndpoint(host.hostUrl, slug).toLowerCase().replace(/\/+$/, "");
  return agents.find((agent) => {
    if (!sameGatewayOrigin(agent.endpoint, host.hostUrl)) {
      return false;
    }
    const agentProfile = (agent.profile ?? "").trim().toLowerCase();
    const agentEndpoint = (agent.endpoint ?? "").trim().toLowerCase().replace(/\/+$/, "");
    return agentProfile === targetSlug || agentEndpoint === targetEndpoint;
  });
}

function formatPrettyName(slug: string): string {
  const clean = slug.trim();
  if (clean.length === 0) return "Hermes Agent";
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

export function HermesHomelabPanel({
  agents,
  initialEditAgentId,
  onAgentsChanged,
  onHostsChanged,
}: {
  agents: AgentSummary[];
  initialEditAgentId?: number | null;
  onAgentsChanged: (next: AgentSummary[], deletedId?: number) => void;
  onHostsChanged?: (hosts: HomelabHost[]) => void;
}) {
  const desk = useDesk();
  const panelId = useId();
  const openAgentDrawer = useOpenAgentDrawer();
  const { state: uiState, toggleGateway } = useRoomUiState();

  const [hosts, setHosts] = useState<HomelabHost[]>(() => readHomelabHosts(localStorage));
  const [probes, setProbes] = useState<Record<string, HermesGatewayProbe>>({});
  const [probingHostIds, setProbingHostIds] = useState<Record<string, boolean>>({});

  // Top-bar Add Gateway & inline Edit Gateway state
  const [addingHost, setAddingHost] = useState(false);
  const [editingHostId, setEditingHostId] = useState<string | null>(null);
  const [hostLabel, setHostLabel] = useState("");
  const [hostUrl, setHostUrl] = useState("");
  const [hostEnvPath, setHostEnvPath] = useState("");
  const [hostFormError, setHostFormError] = useState<string | null>(null);
  const [confirmRemoveHost, setConfirmRemoveHost] = useState<HomelabHost | null>(null);

  // Per-host API key editor state
  const [keyEditorHostId, setKeyEditorHostId] = useState<string | null>(null);
  const [gatewayKeyDrafts, setGatewayKeyDrafts] = useState<Record<string, string>>({});
  const [showGatewayKey, setShowGatewayKey] = useState<Record<string, boolean>>({});
  const [savingKeyHostId, setSavingKeyHostId] = useState<string | null>(null);
  const [hostKeyErrors, setHostKeyErrors] = useState<Record<string, string>>({});

  // Per-host Tolerant Multi-Slug Importer & quick-add state
  const [slugDrafts, setSlugDrafts] = useState<Record<string, string>>({});
  const [dismissedSlugsByHost, setDismissedSlugsByHost] = useState<Record<string, string[]>>({});
  const [batchRunningByHost, setBatchRunningByHost] = useState<Record<string, boolean>>({});
  const [batchResultsByHost, setBatchResultsByHost] = useState<
    Record<string, BatchSlugResult[]>
  >({});
  const [copiedHandoffKey, setCopiedHandoffKey] = useState<string | null>(null);
  const [quickAddingKey, setQuickAddingKey] = useState<string | null>(null);

  // Inline Agent Edit & Top-bar Manual Add Agent state
  const [manualAddOpen, setManualAddOpen] = useState(false);
  const [editingAgentId, setEditingAgentId] = useState<number | null>(null);
  const [agentShowAdvanced, setAgentShowAdvanced] = useState(false);
  const [agentName, setAgentName] = useState("");
  const [agentRole, setAgentRole] = useState("");
  const [agentProfile, setAgentProfile] = useState("");
  const [agentEndpoint, setAgentEndpoint] = useState("http://127.0.0.1:8642/v1");
  const [agentModel, setAgentModel] = useState("");
  const [agentEnvPath, setAgentEnvPath] = useState("");
  const [agentApiKey, setAgentApiKey] = useState("");
  const [showAgentApiKey, setShowAgentApiKey] = useState(false);
  const [savingAgent, setSavingAgent] = useState(false);
  const [agentFormError, setAgentFormError] = useState<string | null>(null);
  const [agentDuplicateHit, setAgentDuplicateHit] = useState<{ id: number; name: string } | null>(
    null,
  );
  const [reorderingAgents, setReorderingAgents] = useState(false);

  // Global feedback & Delete Agent confirmation
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [confirmDeleteAgent, setConfirmDeleteAgent] = useState<AgentSummary | null>(null);

  const inlineAgentNameRef = useRef<HTMLInputElement | null>(null);
  const batchRunTokenRef = useRef<Record<string, number>>({});
  const mountedRef = useRef(true);
  const agentsRef = useRef(agents);
  agentsRef.current = agents;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // Invalidate any in-flight batch runs on unmount
      for (const key of Object.keys(batchRunTokenRef.current)) {
        batchRunTokenRef.current[key] = (batchRunTokenRef.current[key] ?? 0) + 1;
      }
    };
  }, []);

  // Probe all saved gateways on initial mount
  useEffect(() => {
    let cancelled = false;
    const initialHosts = readHomelabHosts(localStorage);
    if (initialHosts.length === 0) {
      return;
    }
    const initialProbing: Record<string, boolean> = {};
    for (const h of initialHosts) {
      initialProbing[h.id] = true;
    }
    setProbingHostIds(initialProbing);

    void Promise.all(
      initialHosts.map(async (host) => {
        try {
          const result = await desk.probeHermesGateway(
            host.hostUrl,
            host.envPath.trim().length > 0 ? host.envPath.trim() : null,
          );
          if (!cancelled) {
            setProbes((current) => ({ ...current, [host.id]: result }));
          }
        } catch (err: unknown) {
          if (!cancelled) {
            setProbes((current) => ({
              ...current,
              [host.id]: {
                ok: false,
                health_ok: false,
                endpoint: host.hostUrl,
                latency_ms: 0,
                models: [],
                profiles: [],
                verified_profiles: [],
                error: errorMessage(err),
              },
            }));
          }
        } finally {
          if (!cancelled) {
            setProbingHostIds((current) => ({ ...current, [host.id]: false }));
          }
        }
      }),
    );

    return () => {
      cancelled = true;
    };
  }, [desk]);

  const cancelInlineEdits = useCallback(() => {
    setAddingHost(false);
    setEditingHostId(null);
    setHostFormError(null);
    setManualAddOpen(false);
    setEditingAgentId(null);
    setAgentFormError(null);
    setAgentDuplicateHit(null);
    setAgentApiKey("");
    setShowAgentApiKey(false);
  }, []);

  const hasActiveInlineForm =
    addingHost || editingHostId !== null || manualAddOpen || editingAgentId !== null;

  useDismissLayer(
    `hermes-homelab-inline-edit-${panelId}`,
    DISMISS_PRIORITY.boardOverlay,
    hasActiveInlineForm,
    cancelInlineEdits,
  );

  const openInlineAgentEdit = useCallback(
    (agent: AgentSummary) => {
      const targetGatewayId = findGatewayIdForAgent(agent, hosts);
      setGatewayCollapsed(targetGatewayId, false);
      setManualAddOpen(false);
      setEditingAgentId(agent.id);
      setAgentShowAdvanced(false);
      setAgentName(agent.name);
      setAgentRole(agent.role);
      setAgentProfile(agent.profile ?? "");
      setAgentEndpoint(agent.endpoint ?? "http://127.0.0.1:8642/v1");
      setAgentModel(agent.model ?? "");
      setAgentEnvPath(agent.env_path ?? "");
      setAgentApiKey("");
      setShowAgentApiKey(false);
      setAgentFormError(null);
      setAgentDuplicateHit(null);
      requestAnimationFrame(() => {
        inlineAgentNameRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        inlineAgentNameRef.current?.focus();
      });
    },
    [hosts],
  );

  useEffect(() => {
    if (initialEditAgentId === undefined || initialEditAgentId === null) {
      return;
    }
    const found = agents.find((agent) => agent.id === initialEditAgentId);
    if (found) {
      openInlineAgentEdit(found);
    }
  }, [initialEditAgentId, agents, openInlineAgentEdit]);

  function openManualAddAgent() {
    setEditingAgentId(null);
    setAddingHost(false);
    setEditingHostId(null);
    const next = !manualAddOpen;
    setManualAddOpen(next);
    if (next) {
      const firstHost = hosts[0];
      setAgentShowAdvanced(true);
      setAgentName("");
      setAgentRole("agent");
      setAgentProfile("");
      setAgentEndpoint(
        firstHost ? buildAgentEndpoint(firstHost.hostUrl, "") : "http://127.0.0.1:8642/v1",
      );
      setAgentModel("");
      setAgentEnvPath(firstHost?.envPath ?? "");
      setAgentApiKey("");
      setShowAgentApiKey(false);
      setAgentFormError(null);
      setAgentDuplicateHit(null);
      requestAnimationFrame(() => {
        inlineAgentNameRef.current?.focus();
      });
    }
  }

  function persistHosts(next: HomelabHost[]) {
    setHosts(next);
    writeHomelabHosts(localStorage, next);
    onHostsChanged?.(next);
  }

  function startAddHost() {
    setEditingHostId(null);
    setManualAddOpen(false);
    setEditingAgentId(null);
    setHostLabel("");
    setHostUrl("");
    setHostEnvPath("");
    setHostFormError(null);
    setAddingHost((open) => !open);
  }

  function startEditHost(host: HomelabHost) {
    setGatewayCollapsed(host.id, false);
    setAddingHost(false);
    setManualAddOpen(false);
    setEditingAgentId(null);
    setEditingHostId((current) => {
      if (current === host.id) {
        return null;
      }
      setHostLabel(host.label);
      setHostUrl(host.hostUrl);
      setHostEnvPath(host.envPath);
      setHostFormError(null);
      return host.id;
    });
  }

  function saveHostForm() {
    const cleanLabel = hostLabel.trim();
    const cleanBase = normalizeHostBase(hostUrl);
    if (cleanLabel.length === 0) {
      setHostFormError("Gateway name is required (e.g. Home or Optiplex).");
      return;
    }
    const validated = validateHermesGatewayUrl(cleanBase);
    if (!validated) {
      setHostFormError(
        "Enter a valid Hermes gateway URL with port :8642 (http:// or https://, no credentials or blocked addresses).",
      );
      return;
    }
    const canonicalBase = validated.replace(/\/p\/[^/]+\/v1$/, "").replace(/\/v1$/, "");
    let savedHost: HomelabHost;
    if (editingHostId !== null) {
      const existing = hosts.find((h) => h.id === editingHostId);
      savedHost = existing
        ? { ...existing, label: cleanLabel, hostUrl: canonicalBase, envPath: hostEnvPath.trim() }
        : {
            id: editingHostId,
            label: cleanLabel,
            hostUrl: canonicalBase,
            envPath: hostEnvPath.trim(),
          };
      persistHosts(hosts.map((host) => (host.id === editingHostId ? savedHost : host)));
      setStatusNote(`Updated gateway ${cleanLabel}.`);
    } else {
      savedHost = {
        id: `host-${Date.now().toString(36)}`,
        label: cleanLabel,
        hostUrl: canonicalBase,
        envPath: hostEnvPath.trim(),
      };
      persistHosts([...hosts, savedHost]);
      setGatewayCollapsed(savedHost.id, false);
      setStatusNote(`Added gateway ${cleanLabel}.`);
    }
    setEditingHostId(null);
    setAddingHost(false);
    setHostLabel("");
    setHostUrl("");
    setHostEnvPath("");
    setHostFormError(null);
    void probeHost(savedHost);
  }

  function confirmDeleteGateway(host: HomelabHost) {
    setConfirmRemoveHost(null);
    persistHosts(hosts.filter((item) => item.id !== host.id));
    setGatewayKeyDrafts((current) => {
      const next = { ...current };
      delete next[host.id];
      return next;
    });
    if (editingHostId === host.id) {
      setEditingHostId(null);
    }
    if (keyEditorHostId === host.id) {
      setKeyEditorHostId(null);
    }
    setStatusNote(
      `Removed gateway ${host.label}. Any existing agents remain available under Other / Unmatched Gateways.`,
    );
  }

  function moveGateway(index: number, direction: "up" | "down") {
    const next = reorderHomelabHosts(hosts, index, direction);
    persistHosts(next);
  }

  async function probeHost(host: HomelabHost) {
    setProbingHostIds((current) => ({ ...current, [host.id]: true }));
    setGlobalError(null);
    try {
      const result = await desk.probeHermesGateway(
        host.hostUrl,
        host.envPath.trim().length > 0 ? host.envPath.trim() : null,
      );
      if (mountedRef.current) {
        setProbes((current) => ({ ...current, [host.id]: result }));
      }
    } catch (err: unknown) {
      if (mountedRef.current) {
        setProbes((current) => ({
          ...current,
          [host.id]: {
            ok: false,
            health_ok: false,
            endpoint: host.hostUrl,
            latency_ms: 0,
            models: [],
            profiles: [],
            verified_profiles: [],
            error: errorMessage(err),
          },
        }));
      }
    } finally {
      if (mountedRef.current) {
        setProbingHostIds((current) => ({ ...current, [host.id]: false }));
      }
    }
  }

  async function saveKeyAndReprobe(host: HomelabHost) {
    const trimmed = (gatewayKeyDrafts[host.id] ?? "").trim();
    if (trimmed.length === 0) {
      setHostKeyErrors((current) => ({
        ...current,
        [host.id]: "Paste the gateway API_SERVER_KEY before saving.",
      }));
      return;
    }
    setSavingKeyHostId(host.id);
    setHostKeyErrors((current) => {
      const next = { ...current };
      delete next[host.id];
      return next;
    });
    setGlobalError(null);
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
        const probeResult = result.probe;
        setProbes((current) => ({ ...current, [host.id]: probeResult }));
      }
      if (!result.ok) {
        setHostKeyErrors((current) => ({ ...current, [host.id]: result.error }));
        return;
      }
      setGatewayKeyDrafts((current) => {
        const next = { ...current };
        delete next[host.id];
        return next;
      });
      setShowGatewayKey((current) => ({ ...current, [host.id]: false }));
      setKeyEditorHostId(null);
      const nextHosts = readHomelabHosts(localStorage);
      setHosts(nextHosts);
      onHostsChanged?.(nextHosts);
      const refreshed = await desk.listAgents();
      onAgentsChanged(refreshed);
      setStatusNote(
        `Verified ${host.label} and updated API key across all agents on this gateway.`,
      );
    } catch (err: unknown) {
      setHostKeyErrors((current) => ({ ...current, [host.id]: errorMessage(err) }));
    } finally {
      setSavingKeyHostId(null);
    }
  }

  async function quickAddDiscoveredCandidate(host: HomelabHost, item: GatewayDiscoveryItem) {
    const key = `${host.id}:${item.key}`;
    if (quickAddingKey !== null) {
      return;
    }
    setQuickAddingKey(key);
    setGlobalError(null);
    setStatusNote(null);
    try {
      const prettyName =
        item.kind === "profile" ? formatPrettyName(item.label) : host.label;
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
      setStatusNote(`Added ${prettyName} from ${host.label}.`);
    } catch (err: unknown) {
      const dup = parseDuplicateAgentError(err);
      if (dup) {
        setStatusNote(`${dup.name || "That agent"} is already in Valdorian Desk.`);
        const existing = agentsRef.current.find((a) => a.id === dup.id);
        if (existing) {
          openInlineAgentEdit(existing);
        }
      } else {
        setGlobalError(errorMessage(err));
      }
    } finally {
      setQuickAddingKey(null);
    }
  }

  async function probeAndAddSingleSlug(
    host: HomelabHost,
    slug: string,
  ): Promise<BatchSlugResult> {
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

  async function runVerifyAndAddBatch(host: HomelabHost, slugsToRun: readonly string[]) {
    if (batchRunningByHost[host.id] || slugsToRun.length === 0) {
      return;
    }
    const token = (batchRunTokenRef.current[host.id] ?? 0) + 1;
    batchRunTokenRef.current[host.id] = token;

    setBatchRunningByHost((current) => ({ ...current, [host.id]: true }));
    setGlobalError(null);
    setBatchResultsByHost((current) => ({
      ...current,
      [host.id]: slugsToRun.map((slug) => ({ slug, status: "pending" })),
    }));
    setSlugDrafts((current) => ({ ...current, [host.id]: "" }));
    setDismissedSlugsByHost((current) => ({ ...current, [host.id]: [] }));

    let addedAny = false;
    try {
      for (let i = 0; i < slugsToRun.length; i += 1) {
        if (!mountedRef.current || batchRunTokenRef.current[host.id] !== token) {
          return;
        }
        const slug = slugsToRun[i];
        if (!slug) {
          continue;
        }
        setBatchResultsByHost((current) => ({
          ...current,
          [host.id]: (current[host.id] ?? []).map((row, idx) =>
            idx === i ? { ...row, status: "probing" } : row,
          ),
        }));

        const outcome = await probeAndAddSingleSlug(host, slug);
        if (!mountedRef.current || batchRunTokenRef.current[host.id] !== token) {
          return;
        }
        if (outcome.status === "added") {
          addedAny = true;
        }
        setBatchResultsByHost((current) => ({
          ...current,
          [host.id]: (current[host.id] ?? []).map((row, idx) => (idx === i ? outcome : row)),
        }));
      }

      if (addedAny && mountedRef.current) {
        const refreshed = await desk.listAgents();
        if (mountedRef.current) {
          onAgentsChanged(refreshed);
        }
      }
    } finally {
      if (mountedRef.current && batchRunTokenRef.current[host.id] === token) {
        setBatchRunningByHost((current) => ({ ...current, [host.id]: false }));
      }
    }
  }

  async function retryBatchSlug(host: HomelabHost, slug: string) {
    if (batchRunningByHost[host.id]) {
      return;
    }
    const token = (batchRunTokenRef.current[host.id] ?? 0) + 1;
    batchRunTokenRef.current[host.id] = token;
    setBatchRunningByHost((current) => ({ ...current, [host.id]: true }));
    setBatchResultsByHost((current) => ({
      ...current,
      [host.id]: (current[host.id] ?? []).map((row) =>
        row.slug.toLowerCase() === slug.toLowerCase()
          ? { ...row, status: "probing", detail: undefined }
          : row,
      ),
    }));
    try {
      const outcome = await probeAndAddSingleSlug(host, slug);
      if (!mountedRef.current || batchRunTokenRef.current[host.id] !== token) {
        return;
      }
      setBatchResultsByHost((current) => ({
        ...current,
        [host.id]: (current[host.id] ?? []).map((row) =>
          row.slug.toLowerCase() === slug.toLowerCase() ? outcome : row,
        ),
      }));
      if (outcome.status === "added") {
        const refreshed = await desk.listAgents();
        if (mountedRef.current) {
          onAgentsChanged(refreshed);
        }
      }
    } finally {
      if (mountedRef.current && batchRunTokenRef.current[host.id] === token) {
        setBatchRunningByHost((current) => ({ ...current, [host.id]: false }));
      }
    }
  }

  async function copyStampHandoff(hostId: string, slug: string) {
    if (!isValidProfileSlug(slug)) {
      return;
    }
    const key = `${hostId}:${slug.toLowerCase()}`;
    try {
      const handoff = buildProfileStampHandoff(slug);
      await navigator.clipboard.writeText(handoff);
      setCopiedHandoffKey(key);
      window.setTimeout(() => {
        setCopiedHandoffKey((current) => (current === key ? null : current));
      }, 2200);
    } catch {
      setGlobalError("Could not access clipboard to copy stamp handoff.");
    }
  }

  function askGatewayAgentForSlugs(host: HomelabHost) {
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

  async function saveAgentForm() {
    const cleanName = agentName.trim();
    const cleanRole = agentRole.trim();
    const cleanEndpoint = agentEndpoint.trim();
    if (cleanName.length === 0 || cleanRole.length === 0) {
      setAgentFormError("Name and role are required.");
      return;
    }
    if (!cleanEndpoint.includes(":8642")) {
      setAgentFormError("Endpoint URL must include :8642.");
      setAgentShowAdvanced(true);
      return;
    }
    setSavingAgent(true);
    setAgentFormError(null);
    setAgentDuplicateHit(null);
    setStatusNote(null);
    try {
      const cleanEnv = agentEnvPath.trim().length > 0 ? agentEnvPath.trim() : null;
      const cleanKey = agentApiKey.trim().length > 0 ? agentApiKey.trim() : null;
      if (editingAgentId === null) {
        await desk.addAgent(
          cleanName,
          cleanRole,
          cleanEndpoint,
          agentModel.trim(),
          agentProfile.trim(),
          cleanEnv,
          cleanKey,
        );
        setStatusNote(`Added ${cleanName}.`);
        setManualAddOpen(false);
      } else {
        await desk.updateAgent(
          editingAgentId,
          cleanName,
          cleanRole,
          cleanEndpoint,
          agentModel.trim(),
          agentProfile.trim(),
          cleanEnv,
          cleanKey,
        );
        setStatusNote(`Updated ${cleanName}.`);
        setEditingAgentId(null);
      }
      const next = await desk.listAgents();
      onAgentsChanged(next);
      setAgentApiKey("");
      setShowAgentApiKey(false);
    } catch (err: unknown) {
      const dup = parseDuplicateAgentError(err);
      if (dup) {
        setAgentDuplicateHit(dup);
        setAgentFormError(
          `Already in Desk as "${dup.name || `Agent #${dup.id}`}". Edit the existing agent instead of creating a duplicate.`,
        );
      } else {
        setAgentFormError(errorMessage(err));
      }
    } finally {
      setSavingAgent(false);
    }
  }

  async function confirmRemoveAgent(agent: AgentSummary) {
    setConfirmDeleteAgent(null);
    setGlobalError(null);
    try {
      await desk.deleteAgent(agent.id);
      const next = await desk.listAgents();
      if (editingAgentId === agent.id) {
        setEditingAgentId(null);
      }
      onAgentsChanged(next, agent.id);
      setStatusNote(`Removed ${agent.name}.`);
    } catch (err: unknown) {
      setGlobalError(errorMessage(err));
    }
  }

  async function reorderAgentInGroup(
    groupAgents: readonly AgentSummary[],
    indexInGroup: number,
    direction: "up" | "down",
  ) {
    if (reorderingAgents) {
      return;
    }
    const orderedIds = computeSwappedAgentOrder(agents, groupAgents, indexInGroup, direction);
    if (!orderedIds) {
      return;
    }
    setReorderingAgents(true);
    setGlobalError(null);
    try {
      const updated = await desk.reorderAgents(orderedIds);
      onAgentsChanged(updated);
    } catch (err: unknown) {
      setGlobalError(errorMessage(err));
    } finally {
      setReorderingAgents(false);
    }
  }

  function navigateToMcpSettings() {
    window.dispatchEvent(
      new CustomEvent("valdorian:navigate", { detail: { route: "/settings?section=mcp" } }),
    );
  }

  // Partition agents by gateway accordion
  const { agentsByHostId, unmatchedAgents } = useMemo(() => {
    const byHost: Record<string, AgentSummary[]> = {};
    for (const host of hosts) {
      byHost[host.id] = [];
    }
    const unmatched: AgentSummary[] = [];
    for (const agent of agents) {
      const matched = hosts.find((host) => sameGatewayOrigin(agent.endpoint, host.hostUrl));
      if (matched) {
        byHost[matched.id]?.push(agent);
      } else {
        unmatched.push(agent);
      }
    }
    return { agentsByHostId: byHost, unmatchedAgents: unmatched };
  }, [agents, hosts]);

  const anyGatewayOnline = hosts.some((host) => probes[host.id]?.ok === true);
  const hasAgents = agents.length > 0;

  function renderAgentInlineForm(isEdit: boolean) {
    return (
      <form
        className="space-y-2.5 rounded-[var(--desk-radius)] border border-primary/40 bg-card p-3"
        onSubmit={(event) => {
          event.preventDefault();
          void saveAgentForm();
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-foreground">
            {isEdit ? `Edit ${agentName || "Agent"}` : "Manual Add Agent"}
          </span>
          <button
            type="button"
            onClick={cancelInlineEdits}
            className="text-[11px] text-muted-foreground hover:text-foreground"
          >
            Cancel
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="block text-[11px] text-muted-foreground">Name</span>
            <input
              ref={inlineAgentNameRef}
              value={agentName}
              placeholder="Rimuru, Frey, Suiren…"
              onChange={(event) => setAgentName(event.currentTarget.value)}
              className="w-full rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary"
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] text-muted-foreground">Role</span>
            <input
              value={agentRole}
              placeholder="agent, homelab ops, calendar…"
              onChange={(event) => setAgentRole(event.currentTarget.value)}
              className="w-full rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary"
            />
          </label>
        </div>

        <button
          type="button"
          aria-expanded={agentShowAdvanced}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
          onClick={() => setAgentShowAdvanced((open) => !open)}
        >
          {agentShowAdvanced ? (
            <ChevronDown size={12} aria-hidden="true" />
          ) : (
            <ChevronRight size={12} aria-hidden="true" />
          )}
          Advanced settings
          <span className="font-mono text-[10px] font-normal opacity-75">
            ({agentProfile ? `/p/${agentProfile}` : "/v1"} · {agentModel || "default"})
          </span>
        </button>

        {agentShowAdvanced ? (
          <div className="space-y-2 rounded border border-border/70 bg-background/60 p-2.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="block text-[11px] text-muted-foreground">
                  Profile slug (optional)
                </span>
                <input
                  value={agentProfile}
                  placeholder="frey"
                  onChange={(event) => setAgentProfile(event.currentTarget.value)}
                  className="w-full rounded border border-border bg-card px-2 py-1 font-mono text-xs outline-none focus:border-primary"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] text-muted-foreground">Model ID</span>
                <input
                  value={agentModel}
                  placeholder="hermes-agent"
                  onChange={(event) => setAgentModel(event.currentTarget.value)}
                  className="w-full rounded border border-border bg-card px-2 py-1 font-mono text-xs outline-none focus:border-primary"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="block text-[11px] text-muted-foreground">
                Endpoint URL (:8642)
              </span>
              <input
                value={agentEndpoint}
                onChange={(event) => setAgentEndpoint(event.currentTarget.value)}
                className="w-full rounded border border-border bg-card px-2 py-1 font-mono text-xs outline-none focus:border-primary"
              />
            </label>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="block text-[11px] text-muted-foreground">
                  Env file (optional)
                </span>
                <input
                  value={agentEnvPath}
                  placeholder="peers/gateway.env"
                  onChange={(event) => setAgentEnvPath(event.currentTarget.value)}
                  className="w-full rounded border border-border bg-card px-2 py-1 font-mono text-xs outline-none focus:border-primary"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] text-muted-foreground">
                  API Key (write-only)
                </span>
                <div className="relative flex items-center">
                  <input
                    type={showAgentApiKey ? "text" : "password"}
                    value={agentApiKey}
                    placeholder={agentEnvPath ? "Keep current key" : "Optional override"}
                    onChange={(event) => setAgentApiKey(event.currentTarget.value)}
                    className="w-full rounded border border-border bg-card py-1 pl-2 pr-8 text-xs outline-none focus:border-primary"
                  />
                  <button
                    type="button"
                    aria-label={showAgentApiKey ? "Hide API key" : "Show API key"}
                    onClick={() => setShowAgentApiKey((v) => !v)}
                    className="absolute right-1.5 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    {showAgentApiKey ? (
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

        {agentFormError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive"
          >
            <span>{agentFormError}</span>
            {agentDuplicateHit ? (
              <button
                type="button"
                onClick={() => {
                  const found = agentsRef.current.find((a) => a.id === agentDuplicateHit.id);
                  if (found) {
                    openInlineAgentEdit(found);
                  }
                }}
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
            onClick={cancelInlineEdits}
            className="rounded border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:bg-accent"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={savingAgent}
            className="rounded bg-primary px-3 py-1 text-[11px] font-medium text-primary-foreground disabled:opacity-50"
          >
            {savingAgent ? "Saving…" : isEdit ? "Save Changes" : "Add Agent"}
          </button>
        </div>
      </form>
    );
  }

  function renderGatewayForm(isEdit: boolean) {
    return (
      <form
        className="space-y-2 rounded-[var(--desk-radius)] border border-primary/40 bg-card p-3"
        onSubmit={(event) => {
          event.preventDefault();
          saveHostForm();
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold text-foreground">
            {isEdit ? "Edit Hermes Gateway" : "Add Hermes Gateway"}
          </p>
          <button
            type="button"
            onClick={cancelInlineEdits}
            className="text-[11px] text-muted-foreground hover:text-foreground"
          >
            Cancel
          </button>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="block text-[11px] text-muted-foreground">Label</span>
            <input
              value={hostLabel}
              placeholder="Home or Optiplex"
              onChange={(event) => setHostLabel(event.currentTarget.value)}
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
              value={hostEnvPath}
              placeholder="peers/gateway.env"
              onChange={(event) => setHostEnvPath(event.currentTarget.value)}
              className="w-full rounded border border-border bg-background px-2 py-1 font-mono text-xs text-foreground outline-none focus:border-primary"
            />
          </label>
        </details>
        {hostFormError ? (
          <p role="alert" className="text-[11px] text-destructive">
            {hostFormError}
          </p>
        ) : null}
        <div className="flex justify-end gap-1.5">
          <button
            type="button"
            className="rounded border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:bg-accent"
            onClick={cancelInlineEdits}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="rounded bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground"
          >
            {isEdit ? "Save Gateway" : "Add Gateway"}
          </button>
        </div>
      </form>
    );
  }

  function renderAgentRows(groupAgents: readonly AgentSummary[]) {
    if (groupAgents.length === 0) {
      return (
        <p className="rounded border border-dashed border-border/70 px-3 py-2 text-[11px] text-muted-foreground">
          No agents added from this gateway yet.
        </p>
      );
    }
    return (
      <ul className="space-y-1.5">
        {groupAgents.map((agent, indexInGroup) => {
          const health = deriveAgentStatus(agent, hosts, probes);
          const indicator = agentStatusIndicator(health);
          const isEditingThis = editingAgentId === agent.id;
          const modelLabel = agent.model?.trim() || "hermes-agent";
          const effortLabel = agent.reasoning_effort
            ? EFFORT_LABELS[agent.reasoning_effort]
            : null;
          return (
            <li key={agent.id} className="space-y-1.5">
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-[var(--desk-radius)] border px-2.5 py-2 ${
                  isEditingThis
                    ? "border-primary bg-accent/40"
                    : "border-border bg-card/80"
                }`}
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-block h-2 w-2 shrink-0 rounded-full ${indicator.dotClass}`}
                      title={indicator.label}
                      aria-label={indicator.label}
                    />
                    <span className="font-semibold text-foreground">{agent.name}</span>
                    <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                      {agentProfileRouteLabel(agent)}
                    </span>
                    <span
                      className="max-w-[14rem] truncate rounded border border-border/70 bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                      title={effortLabel ? `${modelLabel} · ${effortLabel}` : modelLabel}
                    >
                      {modelLabel}
                      {effortLabel ? ` · ${effortLabel}` : ""}
                    </span>
                  </div>
                  <p className="truncate text-[10px] text-muted-foreground">{agent.role}</p>
                </div>

                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    aria-label={`Move ${agent.name} up`}
                    disabled={reorderingAgents || indexInGroup === 0}
                    onClick={() => void reorderAgentInGroup(groupAgents, indexInGroup, "up")}
                    className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
                  >
                    <ArrowUp size={12} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${agent.name} down`}
                    disabled={reorderingAgents || indexInGroup === groupAgents.length - 1}
                    onClick={() => void reorderAgentInGroup(groupAgents, indexInGroup, "down")}
                    className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
                  >
                    <ArrowDown size={12} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Edit ${agent.name}`}
                    className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                    onClick={() => {
                      if (isEditingThis) {
                        cancelInlineEdits();
                      } else {
                        openInlineAgentEdit(agent);
                      }
                    }}
                  >
                    <Pencil size={12} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${agent.name}`}
                    className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => setConfirmDeleteAgent(agent)}
                  >
                    <Trash2 size={12} aria-hidden="true" />
                  </button>
                </div>
              </div>

              {isEditingThis ? renderAgentInlineForm(true) : null}
            </li>
          );
        })}
      </ul>
    );
  }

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
            onClick={startAddHost}
          >
            <Plus size={12} aria-hidden="true" />
            Add Gateway
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-muted-foreground hover:border-primary hover:bg-accent hover:text-foreground"
            onClick={openManualAddAgent}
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

      {addingHost ? renderGatewayForm(false) : null}
      {manualAddOpen ? renderAgentInlineForm(false) : null}

      {/* Single-Column Vertical Stack of Collapsible Gateway Accordions */}
      <div className="space-y-3">
        {hosts.map((host, hostIndex) => {
          const isCollapsed = uiState.collapsedGateways[host.id] === true;
          const probe = probes[host.id];
          const isProbing = probingHostIds[host.id] === true;
          const probeError = probe && !probe.ok ? classifyProbeError(probe) : null;
          const discovery = probe ? partitionGatewayDiscoveries(host, probe, agents) : null;
          const groupAgents = agentsByHostId[host.id] ?? [];

          const showKeySection =
            keyEditorHostId === host.id || probeError?.kind === "auth";
          const savingKey = savingKeyHostId === host.id;
          const keyDraft = gatewayKeyDrafts[host.id] ?? "";
          const keyVisible = showGatewayKey[host.id] === true;
          const keyError = hostKeyErrors[host.id] ?? null;

          const slugDraft = slugDrafts[host.id] ?? "";
          const parsedSlugs = parseProfileSlugsDetailed(slugDraft, 24);
          const dismissedSet = new Set(
            (dismissedSlugsByHost[host.id] ?? []).map((s) => s.toLowerCase()),
          );
          const activeChips = parsedSlugs.slugs.filter(
            (slug) => !dismissedSet.has(slug.toLowerCase()),
          );
          const readySlugs = activeChips.filter(
            (slug) => !isSlugAlreadyInDesk(host, slug, agents),
          );
          const batchRunning = batchRunningByHost[host.id] === true;
          const batchResults = batchResultsByHost[host.id] ?? [];

          return (
            <section
              key={host.id}
              className="rounded-[var(--desk-radius)] border border-border bg-background/60"
            >
              {/* Accordion Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                <button
                  type="button"
                  aria-expanded={!isCollapsed}
                  onClick={() => toggleGateway(host.id)}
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
                    onClick={() => moveGateway(hostIndex, "up")}
                    className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
                  >
                    <ArrowUp size={12} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move gateway ${host.label} down`}
                    disabled={hostIndex === hosts.length - 1}
                    onClick={() => moveGateway(hostIndex, "down")}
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
                      onClick={() => startEditHost(host)}
                    >
                      <Pencil size={11} aria-hidden="true" />
                      Edit Gateway
                    </button>
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-medium hover:border-primary hover:bg-accent"
                      onClick={() =>
                        setKeyEditorHostId((current) => (current === host.id ? null : host.id))
                      }
                    >
                      <KeyRound size={11} aria-hidden="true" />
                      {host.envPath ? "Update Key" : "Set Key"}
                    </button>
                    <button
                      type="button"
                      disabled={isProbing}
                      className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-medium hover:border-primary hover:bg-accent disabled:opacity-50"
                      onClick={() => void probeHost(host)}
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
                            void quickAddDiscoveredCandidate(host, discovery.defaultCandidate);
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
                          onClick={() => void quickAddDiscoveredCandidate(host, item)}
                        >
                          <Plus size={10} aria-hidden="true" />
                          Add {item.label}
                        </button>
                      ))}

                    {!host.builtin ? (
                      <button
                        type="button"
                        className="ml-auto inline-flex items-center gap-1 rounded border border-destructive/40 bg-destructive/10 px-2 py-1 text-[11px] font-medium text-destructive hover:bg-destructive/20"
                        onClick={() => setConfirmRemoveHost(host)}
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
                  {editingHostId === host.id ? renderGatewayForm(true) : null}

                  {/* Inline API Key Section + Shared GatewayKeyHelper */}
                  {showKeySection ? (
                    <div className="space-y-2 rounded-[var(--desk-radius)] border border-border bg-card/70 p-2.5">
                      <form
                        className="flex flex-wrap items-center gap-1.5"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void saveKeyAndReprobe(host);
                        }}
                      >
                        <div className="relative flex min-w-[12rem] flex-1 items-center">
                          <input
                            type={keyVisible ? "text" : "password"}
                            value={keyDraft}
                            placeholder="Paste API_SERVER_KEY (or full export line)…"
                            aria-label={`API key for ${host.label}`}
                            autoComplete="off"
                            onChange={(event) => {
                              const val = event.currentTarget.value;
                              setGatewayKeyDrafts((current) => ({ ...current, [host.id]: val }));
                            }}
                            className="w-full rounded border border-border bg-background py-1 pl-2 pr-8 text-[11px] outline-none focus:border-primary"
                          />
                          <button
                            type="button"
                            aria-label={keyVisible ? "Hide API key" : "Show API key"}
                            onClick={() =>
                              setShowGatewayKey((current) => ({
                                ...current,
                                [host.id]: !keyVisible,
                              }))
                            }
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
                    <div className="space-y-2 rounded-[var(--desk-radius)] border border-border/80 bg-card/60 p-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-foreground">
                          Add Named Profiles (Verify &amp; Add All)
                        </span>
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-[10px] font-medium text-muted-foreground hover:border-primary hover:text-foreground"
                          onClick={() => askGatewayAgentForSlugs(host)}
                        >
                          <MessageSquare size={10} aria-hidden="true" />
                          Ask Agent for Slugs
                        </button>
                      </div>

                      <div className="space-y-1.5">
                        <textarea
                          rows={2}
                          value={slugDraft}
                          placeholder="Paste one or more slugs, markdown list, fenced code block, JSON array, or /p/<slug>/v1 URLs…"
                          aria-label={`Profile slugs for ${host.label}`}
                          disabled={batchRunning}
                          onChange={(event) => {
                            const val = event.currentTarget.value;
                            setSlugDrafts((current) => ({ ...current, [host.id]: val }));
                            setDismissedSlugsByHost((current) => ({ ...current, [host.id]: [] }));
                          }}
                          className="w-full resize-y rounded border border-border bg-background px-2 py-1.5 font-mono text-[11px] outline-none focus:border-primary disabled:opacity-50"
                        />

                        {/* Suggested Local Profiles (Unverified until clicked) */}
                        {discovery && discovery.suggestedLocalSlugs.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="text-[10px] text-muted-foreground">
                              Local profiles detected:
                            </span>
                            {discovery.suggestedLocalSlugs.map((slug) => (
                              <button
                                key={slug}
                                type="button"
                                disabled={batchRunning}
                                className="rounded border border-dashed border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-foreground hover:border-primary disabled:opacity-50"
                                onClick={() => void runVerifyAndAddBatch(host, [slug])}
                              >
                                + {slug}
                              </button>
                            ))}
                          </div>
                        ) : null}

                        {/* Live Removable Chip Queue */}
                        {activeChips.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {activeChips.map((slug) => {
                              const already = isSlugAlreadyInDesk(host, slug, agents);
                              return (
                                <span
                                  key={slug}
                                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] ${
                                    already
                                      ? "border-border bg-muted text-muted-foreground"
                                      : "border-primary/40 bg-primary/10 text-foreground"
                                  }`}
                                >
                                  <span>{slug}</span>
                                  <span className="font-sans text-[9px] opacity-80">
                                    · {already ? "Already in Desk" : "Ready"}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label={`Remove ${slug}`}
                                    onClick={() =>
                                      setDismissedSlugsByHost((current) => ({
                                        ...current,
                                        [host.id]: [...(current[host.id] ?? []), slug],
                                      }))
                                    }
                                    className="rounded-full p-0.5 hover:bg-accent"
                                  >
                                    <X size={9} aria-hidden="true" />
                                  </button>
                                </span>
                              );
                            })}
                          </div>
                        ) : null}

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[10px] text-muted-foreground">
                            {parsedSlugs.ignoredCount > 0
                              ? `Ignored ${parsedSlugs.ignoredCount} non-slug token${
                                  parsedSlugs.ignoredCount === 1 ? "" : "s"
                                }.`
                              : "Supports up to 24 slugs in one batch."}
                          </span>
                          <button
                            type="button"
                            disabled={batchRunning || readySlugs.length === 0}
                            onClick={() => void runVerifyAndAddBatch(host, readySlugs)}
                            className="inline-flex items-center gap-1 rounded bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground disabled:opacity-50"
                          >
                            {batchRunning ? (
                              <Loader2 size={11} className="animate-spin" aria-hidden="true" />
                            ) : (
                              <Plus size={11} aria-hidden="true" />
                            )}
                            {batchRunning
                              ? "Verifying…"
                              : `Verify & Add All${
                                  readySlugs.length > 0 ? ` (${readySlugs.length})` : ""
                                }`}
                          </button>
                        </div>
                      </div>

                      {/* Inline Batch Result List (zero popups) */}
                      {batchResults.length > 0 ? (
                        <div className="space-y-1.5 border-t border-border/60 pt-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-medium text-muted-foreground">
                              Batch Verification Results
                            </span>
                            {!batchRunning ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setBatchResultsByHost((current) => {
                                    const next = { ...current };
                                    delete next[host.id];
                                    return next;
                                  })
                                }
                                className="text-[10px] text-muted-foreground hover:text-foreground"
                              >
                                Clear
                              </button>
                            ) : null}
                          </div>

                          <ul className="space-y-1">
                            {batchResults.map((row) => {
                              const handoffKey = `${host.id}:${row.slug.toLowerCase()}`;
                              return (
                                <li
                                  key={row.slug}
                                  className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2 py-1.5 text-[11px] ${
                                    row.status === "profile_key_unset"
                                      ? "border-amber-500/40 bg-amber-500/10"
                                      : row.status === "error"
                                        ? "border-destructive/40 bg-destructive/10"
                                        : row.status === "added"
                                          ? "border-emerald-500/30 bg-emerald-500/10"
                                          : "border-border bg-background"
                                  }`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <code className="font-mono font-semibold text-foreground">
                                        {row.slug}
                                      </code>
                                      {row.status === "pending" ? (
                                        <span className="text-[10px] text-muted-foreground">
                                          Queued…
                                        </span>
                                      ) : row.status === "probing" ? (
                                        <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                                          <Loader2
                                            size={10}
                                            className="animate-spin"
                                            aria-hidden="true"
                                          />
                                          Verifying…
                                        </span>
                                      ) : row.status === "added" ? (
                                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                                          <CheckCircle2 size={10} aria-hidden="true" />
                                          Added{row.model ? ` · ${row.model}` : ""}
                                        </span>
                                      ) : row.status === "profile_key_unset" ? (
                                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--desk-warn)]">
                                          <AlertTriangle size={10} aria-hidden="true" />
                                          Profile has no API key yet
                                        </span>
                                      ) : row.status === "duplicate" ? (
                                        <span className="text-[10px] font-medium text-muted-foreground">
                                          Already in Desk
                                          {row.duplicateAgentName
                                            ? ` (${row.duplicateAgentName})`
                                            : ""}
                                        </span>
                                      ) : (
                                        <span className="text-[10px] text-destructive">
                                          {row.detail ?? "Could not verify profile."}
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex shrink-0 items-center gap-1">
                                    {row.status === "profile_key_unset" ? (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => void copyStampHandoff(host.id, row.slug)}
                                          className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-foreground hover:border-primary"
                                        >
                                          {copiedHandoffKey === handoffKey ? (
                                            <Check
                                              size={10}
                                              className="text-emerald-500"
                                              aria-hidden="true"
                                            />
                                          ) : (
                                            <Copy size={10} aria-hidden="true" />
                                          )}
                                          {copiedHandoffKey === handoffKey
                                            ? "Copied Handoff"
                                            : "Copy Stamp Handoff"}
                                        </button>
                                        <button
                                          type="button"
                                          disabled={batchRunning}
                                          onClick={() => void retryBatchSlug(host, row.slug)}
                                          className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-foreground hover:border-primary disabled:opacity-50"
                                        >
                                          <RotateCw size={10} aria-hidden="true" />
                                          Retry
                                        </button>
                                      </>
                                    ) : row.status === "duplicate" &&
                                      row.duplicateAgentId !== undefined ? (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const found = agentsRef.current.find(
                                            (a) => a.id === row.duplicateAgentId,
                                          );
                                          if (found) {
                                            openInlineAgentEdit(found);
                                          }
                                        }}
                                        className="rounded border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-foreground hover:border-primary"
                                      >
                                        Edit existing
                                      </button>
                                    ) : row.status === "error" ? (
                                      <button
                                        type="button"
                                        disabled={batchRunning}
                                        onClick={() => void retryBatchSlug(host, row.slug)}
                                        className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-foreground hover:border-primary disabled:opacity-50"
                                      >
                                        <RotateCw size={10} aria-hidden="true" />
                                        Retry
                                      </button>
                                    ) : null}
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {/* Gateway's Agents List */}
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Agents on {host.label} ({groupAgents.length})
                    </div>
                    {renderAgentRows(groupAgents)}
                  </div>
                </div>
              ) : null}
            </section>
          );
        })}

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
                {renderAgentRows(unmatchedAgents)}
              </div>
            ) : null}
          </section>
        ) : null}
      </div>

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
          title={`Remove gateway ${confirmRemoveHost.label}?`}
          body="This removes the saved gateway entry from this list. Existing agents on this host will remain intact under Other / Unmatched Gateways."
          confirmLabel="Remove gateway"
          onCancel={() => setConfirmRemoveHost(null)}
          onConfirm={() => confirmDeleteGateway(confirmRemoveHost)}
        />
      ) : null}
    </div>
  );
}
