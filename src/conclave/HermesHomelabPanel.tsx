import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Plug,
  Plus,
  Server,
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
import { setGatewayCollapsed, useRoomUiState } from "../desk/roomUiState";
import { configureRemoteHermesGateway } from "../mcpSettings";
import { useOpenAgentDrawer } from "./deskScope";
import { AgentCardGrid, GatewayAccordionCard } from "./GatewayAccordionCard";
import {
  buildAgentEndpoint,
  buildProfileStampHandoff,
  computeSwappedAgentOrder,
  isValidProfileSlug,
  normalizeHostBase,
  parseDuplicateAgentError,
  readHomelabHosts,
  reorderHomelabHosts,
  sameGatewayOrigin,
  writeHomelabHosts,
  type GatewayDiscoveryItem,
  type HomelabHost,
} from "./homelabModel";
import type { BatchSlugResult } from "./MultiSlugImporter";

const UNMATCHED_GATEWAY_ID = "__unmatched__";

function findGatewayIdForAgent(agent: AgentSummary, hosts: readonly HomelabHost[]): string {
  const match = hosts.find((host) => sameGatewayOrigin(agent.endpoint, host.hostUrl));
  return match ? match.id : UNMATCHED_GATEWAY_ID;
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
  const handledInitialEditRef = useRef<number | null>(null);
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
      handledInitialEditRef.current = null;
      return;
    }
    if (handledInitialEditRef.current === initialEditAgentId) {
      return;
    }
    const found = agents.find((agent) => agent.id === initialEditAgentId);
    if (found) {
      handledInitialEditRef.current = initialEditAgentId;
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

  const handleToggleEditAgent = useCallback(
    (agent: AgentSummary) => {
      if (editingAgentId === agent.id) {
        cancelInlineEdits();
      } else {
        openInlineAgentEdit(agent);
      }
    },
    [editingAgentId, cancelInlineEdits, openInlineAgentEdit],
  );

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
          const groupAgents = agentsByHostId[host.id] ?? [];
          const keyVisible = showGatewayKey[host.id] === true;
          return (
            <GatewayAccordionCard
              key={host.id}
              host={host}
              hostIndex={hostIndex}
              hostCount={hosts.length}
              hosts={hosts}
              probes={probes}
              agents={agents}
              groupAgents={groupAgents}
              isCollapsed={uiState.collapsedGateways[host.id] === true}
              isProbing={probingHostIds[host.id] === true}
              isEditingGateway={editingHostId === host.id}
              showKeyEditor={keyEditorHostId === host.id}
              savingKey={savingKeyHostId === host.id}
              keyDraft={gatewayKeyDrafts[host.id] ?? ""}
              keyVisible={keyVisible}
              keyError={hostKeyErrors[host.id] ?? null}
              quickAddingKey={quickAddingKey}
              slugDraft={slugDrafts[host.id] ?? ""}
              dismissedSlugs={dismissedSlugsByHost[host.id] ?? []}
              batchRunning={batchRunningByHost[host.id] === true}
              batchResults={batchResultsByHost[host.id] ?? []}
              copiedHandoffKey={copiedHandoffKey}
              editingAgentId={editingAgentId}
              reorderingAgents={reorderingAgents}
              gatewayEditForm={renderGatewayForm(true)}
              inlineAgentEditor={renderAgentInlineForm(true)}
              onToggleCollapse={() => toggleGateway(host.id)}
              onMoveGateway={(direction) => moveGateway(hostIndex, direction)}
              onEditGateway={() => startEditHost(host)}
              onToggleKeyEditor={() =>
                setKeyEditorHostId((current) => (current === host.id ? null : host.id))
              }
              onProbeHost={() => void probeHost(host)}
              onQuickAddCandidate={(item) => void quickAddDiscoveredCandidate(host, item)}
              onRequestRemoveHost={() => setConfirmRemoveHost(host)}
              onKeyDraftChange={(val) =>
                setGatewayKeyDrafts((current) => ({ ...current, [host.id]: val }))
              }
              onToggleKeyVisible={() =>
                setShowGatewayKey((current) => ({ ...current, [host.id]: !keyVisible }))
              }
              onSaveKeyAndReprobe={() => void saveKeyAndReprobe(host)}
              onSlugDraftChange={(val) => {
                setSlugDrafts((current) => ({ ...current, [host.id]: val }));
                setDismissedSlugsByHost((current) => ({ ...current, [host.id]: [] }));
              }}
              onDismissSlug={(slug) =>
                setDismissedSlugsByHost((current) => ({
                  ...current,
                  [host.id]: [...(current[host.id] ?? []), slug],
                }))
              }
              onAskAgentForSlugs={() => askGatewayAgentForSlugs(host)}
              onRunBatch={(slugs) => void runVerifyAndAddBatch(host, slugs)}
              onRetrySlug={(slug) => void retryBatchSlug(host, slug)}
              onClearResults={() =>
                setBatchResultsByHost((current) => {
                  const next = { ...current };
                  delete next[host.id];
                  return next;
                })
              }
              onCopyStampHandoff={(slug) => void copyStampHandoff(host.id, slug)}
              onEditDuplicateAgent={(agentId) => {
                const found = agentsRef.current.find((a) => a.id === agentId);
                if (found) {
                  openInlineAgentEdit(found);
                }
              }}
              onReorderAgent={(indexInGroup, direction) =>
                void reorderAgentInGroup(groupAgents, indexInGroup, direction)
              }
              onToggleEditAgent={handleToggleEditAgent}
              onRequestDeleteAgent={(agent) => setConfirmDeleteAgent(agent)}
            />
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
                <AgentCardGrid
                  groupAgents={unmatchedAgents}
                  hosts={hosts}
                  probes={probes}
                  editingAgentId={editingAgentId}
                  reorderingAgents={reorderingAgents}
                  onReorderAgent={(indexInGroup, direction) =>
                    void reorderAgentInGroup(unmatchedAgents, indexInGroup, direction)
                  }
                  onToggleEditAgent={handleToggleEditAgent}
                  onRequestDeleteAgent={(agent) => setConfirmDeleteAgent(agent)}
                  inlineEditor={renderAgentInlineForm(true)}
                />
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
