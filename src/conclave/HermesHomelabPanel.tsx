import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  KeyRound,
  Loader2,
  MessageSquare,
  Pencil,
  Plus,
  Radio,
  Server,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { ConfirmDialog } from "../ConfirmDialog";
import { useOpenAgentDrawer } from "./deskScope";
import {
  useDesk,
  errorMessage,
  type AgentSummary,
  type HermesGatewayProbe,
} from "../desk";
import {
  buildAgentEndpoint,
  classifyProbeError,
  deriveAgentStatus,
  inferAgentCapabilities,
  inferHostLabel,
  isValidProfileSlug,
  normalizeHostBase,
  parseProfileSlugs,
  partitionGatewayDiscoveries,
  readHomelabHosts,
  sameGatewayOrigin,
  writeHomelabHosts,
  type AgentHealthStatus,
  type GatewayDiscoveryItem,
  type HomelabHost,
} from "./homelabModel";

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
  const [hosts, setHosts] = useState<HomelabHost[]>(() => readHomelabHosts(localStorage));
  const [probes, setProbes] = useState<Record<string, HermesGatewayProbe>>({});
  const [probingHostId, setProbingHostId] = useState<string | null>(null);
  const [addingHost, setAddingHost] = useState(false);
  const [editingHostId, setEditingHostId] = useState<string | null>(null);
  const [hostLabel, setHostLabel] = useState("");
  const [hostUrl, setHostUrl] = useState("");
  const [hostEnvPath, setHostEnvPath] = useState("");

  // Per-host inline API key & slug verification state
  const [keyEditorHostId, setKeyEditorHostId] = useState<string | null>(null);
  const [gatewayKeyDrafts, setGatewayKeyDrafts] = useState<Record<string, string>>({});
  const [savingKeyHostId, setSavingKeyHostId] = useState<string | null>(null);
  const [slugDrafts, setSlugDrafts] = useState<Record<string, string>>({});
  const [verifyingSlugKey, setVerifyingSlugKey] = useState<string | null>(null);
  const [hostSlugErrors, setHostSlugErrors] = useState<Record<string, string>>({});

  // Add / Edit Agent form (simple-first + collapsible Advanced)
  const [editingId, setEditingId] = useState<number | null>(null);
  const [selectedHostBase, setSelectedHostBase] = useState<string | null>(null);
  const [endpointTouched, setEndpointTouched] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [profile, setProfile] = useState("");
  const [endpoint, setEndpoint] = useState("http://127.0.0.1:8642/v1");
  const [model, setModel] = useState("");
  const [envPath, setEnvPath] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<AgentSummary | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const openAgentDrawer = useOpenAgentDrawer();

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

  useEffect(() => {
    let cancelled = false;
    const initialHosts = readHomelabHosts(localStorage);
    if (initialHosts.length === 0) {
      return;
    }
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
        }
      }),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (initialEditAgentId === undefined || initialEditAgentId === null) {
      return;
    }
    const found = agents.find((agent) => agent.id === initialEditAgentId);
    if (found) {
      startEdit(found);
    }
  }, [initialEditAgentId, agents]);

  function focusNameInput() {
    requestAnimationFrame(() => {
      nameInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      nameInputRef.current?.focus();
    });
  }

  function persistHosts(next: HomelabHost[]) {
    setHosts(next);
    writeHomelabHosts(localStorage, next);
    onHostsChanged?.(next);
  }

  function startEditHost(host: HomelabHost) {
    setEditingHostId(host.id);
    setHostLabel(host.label);
    setHostUrl(host.hostUrl);
    setHostEnvPath(host.envPath);
    setAddingHost(true);
    setFormError(null);
  }

  function saveHostForm() {
    const cleanLabel = hostLabel.trim();
    const cleanBase = normalizeHostBase(hostUrl);
    if (cleanLabel.length === 0) {
      setFormError("Host label is required (e.g. Home or Optiplex).");
      return;
    }
    if (!cleanBase.includes(":8642")) {
      setFormError("Base URL must include port :8642 (e.g. http://host:8642).");
      return;
    }
    if (editingHostId !== null) {
      const next = hosts.map((host) =>
        host.id === editingHostId
          ? { ...host, label: cleanLabel, hostUrl: cleanBase, envPath: hostEnvPath.trim() }
          : host,
      );
      persistHosts(next);
    } else {
      const id = `host-${Date.now().toString(36)}`;
      const next: HomelabHost[] = [
        ...hosts,
        { id, label: cleanLabel, hostUrl: cleanBase, envPath: hostEnvPath.trim() },
      ];
      persistHosts(next);
    }
    setEditingHostId(null);
    setHostLabel("");
    setHostUrl("");
    setHostEnvPath("");
    setAddingHost(false);
    setFormError(null);
  }

  function prefillVerifiedCandidate(host: HomelabHost, item: GatewayDiscoveryItem, note: string) {
    const cleanLabel = item.label.trim();
    const prettyName =
      item.kind === "profile"
        ? cleanLabel.charAt(0).toUpperCase() + cleanLabel.slice(1)
        : host.label;
    setEditingId(null);
    setSelectedHostBase(normalizeHostBase(host.hostUrl));
    setEndpointTouched(false);
    setShowAdvanced(false);
    setName(prettyName);
    setRole("agent");
    setProfile(item.profile);
    setEndpoint(item.endpoint);
    setModel(item.model);
    setEnvPath(item.envPath);
    setApiKey("");
    setFormError(null);
    setStatusNote(note);
    focusNameInput();
  }

  async function verifyAndAddSlug(host: HomelabHost, rawSlug: string) {
    const slugs = parseProfileSlugs(rawSlug);
    if (slugs.length === 0) {
      setHostSlugErrors((current) => ({
        ...current,
        [host.id]:
          "Enter one or more profile slugs (e.g. diablo or diablo, hinata, suiren).",
      }));
      return;
    }
    const invalid = slugs.filter((slug) => !isValidProfileSlug(slug));
    if (invalid.length > 0) {
      setHostSlugErrors((current) => ({
        ...current,
        [host.id]:
          `Invalid slug${invalid.length === 1 ? "" : "s"} (${invalid.join(", ")}). Slugs must start with a letter or number and use only letters, numbers, '-' or '_'.`,
      }));
      return;
    }
    const hostEnvPath = host.envPath.trim();
    const envArg = hostEnvPath.length > 0 ? hostEnvPath : null;
    setHostSlugErrors((current) => {
      const next = { ...current };
      delete next[host.id];
      return next;
    });
    setFormError(null);

    if (slugs.length === 1) {
      const cleanSlug = slugs[0];
      const verifyKey = `${host.id}:${cleanSlug.toLowerCase()}`;
      setVerifyingSlugKey(verifyKey);
      try {
        const res = await desk.probeHermesProfile(host.hostUrl, cleanSlug, envArg);
        if (!res.ok) {
          setHostSlugErrors((current) => ({
            ...current,
            [host.id]: res.error ?? "Could not verify that profile on this gateway.",
          }));
          return;
        }
        setSlugDrafts((current) => ({ ...current, [host.id]: "" }));
        const verifiedModel = res.model ?? res.slug;
        prefillVerifiedCandidate(
          host,
          {
            kind: "profile",
            key: `verified:${res.slug.toLowerCase()}`,
            label: res.slug,
            endpoint: res.endpoint,
            model: verifiedModel,
            profile: res.slug,
            envPath: hostEnvPath,
          },
          `Verified live on ${host.label} (model: ${verifiedModel}). Confirm Name & Role and click Add Agent.`,
        );
      } catch (err: unknown) {
        setHostSlugErrors((current) => ({
          ...current,
          [host.id]: errorMessage(err),
        }));
      } finally {
        setVerifyingSlugKey(null);
      }
      return;
    }

    // Bulk verify & add: probe each slug sequentially and add all verified profiles.
    setVerifyingSlugKey(`${host.id}:bulk`);
    const added: string[] = [];
    const skipped: string[] = [];
    const failed: string[] = [];
    try {
      const existingProfiles = new Set(
        agents
          .filter(
            (agent) =>
              agent.endpoint !== null &&
              sameGatewayOrigin(agent.endpoint, host.hostUrl) &&
              agent.profile !== null &&
              agent.profile.trim().length > 0,
          )
          .map((agent) => (agent.profile ?? "").trim().toLowerCase()),
      );
      for (const slug of slugs) {
        if (existingProfiles.has(slug.toLowerCase())) {
          skipped.push(slug);
          continue;
        }
        try {
          const res = await desk.probeHermesProfile(host.hostUrl, slug, envArg);
          if (!res.ok) {
            failed.push(`${slug} (${res.error ?? "not served"})`);
            continue;
          }
          const verifiedModel = res.model ?? res.slug;
          const prettyName = res.slug.charAt(0).toUpperCase() + res.slug.slice(1);
          await desk.addAgent(
            prettyName,
            "agent",
            res.endpoint,
            verifiedModel,
            res.slug,
            hostEnvPath,
            null,
          );
          existingProfiles.add(res.slug.toLowerCase());
          added.push(res.slug);
        } catch (err: unknown) {
          failed.push(`${slug} (${errorMessage(err)})`);
        }
      }
      if (added.length > 0) {
        const refreshed = await desk.listAgents();
        onAgentsChanged(refreshed);
      }
      setSlugDrafts((current) => ({ ...current, [host.id]: "" }));
      const parts: string[] = [];
      if (added.length > 0) {
        parts.push(
          `Verified & added ${added.length} agent${added.length === 1 ? "" : "s"} on ${host.label}: ${added.join(", ")}.`,
        );
      }
      if (skipped.length > 0) {
        parts.push(`Already in Desk: ${skipped.join(", ")}.`);
      }
      if (parts.length > 0) {
        setStatusNote(parts.join(" "));
      }
      if (failed.length > 0) {
        setHostSlugErrors((current) => ({
          ...current,
          [host.id]: `Could not verify: ${failed.join("; ")}`,
        }));
      }
    } finally {
      setVerifyingSlugKey(null);
    }
  }

  async function saveKeyAndReprobe(host: HomelabHost) {
    const trimmed = (gatewayKeyDrafts[host.id] ?? "").trim();
    if (trimmed.length === 0) {
      setFormError("Paste the gateway API_SERVER_KEY before saving.");
      return;
    }
    setSavingKeyHostId(host.id);
    setFormError(null);
    try {
      const relEnvPath = await desk.saveGatewayApiKey(host.label, trimmed, host.hostUrl);
      setGatewayKeyDrafts((current) => {
        const next = { ...current };
        delete next[host.id];
        return next;
      });
      setKeyEditorHostId(null);
      const updatedHost: HomelabHost = { ...host, envPath: relEnvPath };
      persistHosts(hosts.map((item) => (item.id === host.id ? updatedHost : item)));
      const matchingAgents = agents.filter((agent) =>
        sameGatewayOrigin(agent.endpoint, host.hostUrl),
      );
      if (matchingAgents.length > 0) {
        await Promise.all(
          matchingAgents.map((agent) =>
            desk.updateAgent(
              agent.id,
              agent.name,
              agent.role,
              agent.endpoint ?? buildAgentEndpoint(host.hostUrl, agent.profile ?? ""),
              agent.model ?? "",
              agent.profile ?? "",
              relEnvPath,
              null,
            ),
          ),
        );
        const refreshed = await desk.listAgents();
        onAgentsChanged(refreshed);
      }
      setStatusNote(
        matchingAgents.length > 0
          ? `Saved key to ${relEnvPath} and synced ${matchingAgents.length} agent${matchingAgents.length === 1 ? "" : "s"}. Re-probing ${host.label}…`
          : `Saved key to ${relEnvPath}. Re-probing ${host.label}…`,
      );
      await probeHost(updatedHost);
    } catch (err: unknown) {
      setFormError(errorMessage(err));
    } finally {
      setSavingKeyHostId(null);
    }
  }

  function removeCustomHost(id: string) {
    persistHosts(hosts.filter((host) => host.id !== id));
    setGatewayKeyDrafts((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  async function probeHost(host: HomelabHost) {
    setProbingHostId(host.id);
    setFormError(null);
    setHostSlugErrors((current) => {
      const next = { ...current };
      delete next[host.id];
      return next;
    });
    try {
      const result = await desk.probeHermesGateway(
        host.hostUrl,
        host.envPath.trim().length > 0 ? host.envPath.trim() : null,
      );
      setProbes((current) => ({ ...current, [host.id]: result }));
    } catch (err: unknown) {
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
    } finally {
      setProbingHostId(null);
    }
  }

  function useHostManually(host: HomelabHost) {
    setEditingId(null);
    setSelectedHostBase(normalizeHostBase(host.hostUrl));
    setEndpointTouched(false);
    setShowAdvanced(true);
    setName("");
    setRole("agent");
    setProfile("");
    setEndpoint(buildAgentEndpoint(host.hostUrl, ""));
    const probe = probes[host.id];
    setModel(probe?.ok && probe.models[0] ? probe.models[0] : "");
    setEnvPath(host.envPath);
    setApiKey("");
    setFormError(null);
    setStatusNote(`Manual setup from ${host.label}.`);
    focusNameInput();
  }

  function startEdit(agent: AgentSummary) {
    setEditingId(agent.id);
    setSelectedHostBase(null);
    setEndpointTouched(true);
    setShowAdvanced(false);
    setName(agent.name);
    setRole(agent.role);
    setProfile(agent.profile ?? "");
    setEndpoint(agent.endpoint ?? "http://127.0.0.1:8642/v1");
    setModel(agent.model ?? "");
    setEnvPath(agent.env_path ?? "");
    setApiKey("");
    setFormError(null);
    setStatusNote(null);
  }

  function resetForm() {
    setEditingId(null);
    setSelectedHostBase(null);
    setEndpointTouched(false);
    setShowAdvanced(false);
    setName("");
    setRole("");
    setProfile("");
    setEndpoint("http://127.0.0.1:8642/v1");
    setModel("");
    setEnvPath("");
    setApiKey("");
    setFormError(null);
    setStatusNote(null);
  }

  async function saveAgent() {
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
    setStatusNote(null);
    try {
      const cleanEnv = envPath.trim().length > 0 ? envPath.trim() : null;
      const cleanKey = apiKey.trim().length > 0 ? apiKey.trim() : null;
      if (editingId === null) {
        await desk.addAgent(
          cleanName,
          cleanRole,
          cleanEndpoint,
          model.trim(),
          profile.trim(),
          cleanEnv,
          cleanKey,
        );
        setStatusNote(`Added ${cleanName}.`);
      } else {
        await desk.updateAgent(
          editingId,
          cleanName,
          cleanRole,
          cleanEndpoint,
          model.trim(),
          profile.trim(),
          cleanEnv,
          cleanKey,
        );
        setStatusNote(`Updated ${cleanName}.`);
      }
      const next = await desk.listAgents();
      onAgentsChanged(next);
      setApiKey("");
    } catch (err: unknown) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function confirmRemoveAgent(agent: AgentSummary) {
    setConfirmDelete(null);
    setFormError(null);
    try {
      await desk.deleteAgent(agent.id);
      const next = await desk.listAgents();
      if (editingId === agent.id) {
        resetForm();
      }
      onAgentsChanged(next, agent.id);
      setStatusNote(`Removed ${agent.name}.`);
    } catch (err: unknown) {
      setFormError(errorMessage(err));
    }
  }

  return (
    <div className="grid grid-cols-1 items-start gap-5 text-xs text-foreground lg:grid-cols-2">
      {/* Left Column: Gateways + Simple-First Confirm Form */}
      <div className="space-y-5">
      {/* Section A: Hermes Gateways */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <Server size={13} strokeWidth={1.5} aria-hidden="true" />
            Hermes Gateways (:8642)
          </h3>
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-[11px] font-medium hover:bg-accent"
            onClick={() => {
              setEditingHostId(null);
              setHostLabel("");
              setHostUrl("");
              setHostEnvPath("");
              setAddingHost((open) => !open);
            }}
          >
            <Plus size={12} aria-hidden="true" />
            Add Gateway
          </button>
        </div>

        {addingHost ? (
          <form
            className="space-y-2 rounded-[var(--desk-radius)] border border-border bg-background/70 p-2.5"
            onSubmit={(event) => {
              event.preventDefault();
              saveHostForm();
            }}
          >
            <p className="text-[11px] font-semibold text-foreground">
              {editingHostId ? "Edit Hermes Gateway" : "Add Hermes Gateway"}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="block text-[11px] text-muted-foreground">Label</span>
                <input
                  value={hostLabel}
                  placeholder="Home or Optiplex"
                  onChange={(event) => setHostLabel(event.currentTarget.value)}
                  className="w-full rounded border border-border bg-card px-2 py-1 text-xs outline-none focus:border-primary"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] text-muted-foreground">Base URL (:8642)</span>
                <input
                  value={hostUrl}
                  placeholder="http://host:8642"
                  onChange={(event) => setHostUrl(event.currentTarget.value)}
                  className="w-full rounded border border-border bg-card px-2 py-1 font-mono text-xs outline-none focus:border-primary"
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
                  className="w-full rounded border border-border bg-card px-2 py-1 font-mono text-xs text-foreground outline-none focus:border-primary"
                />
              </label>
            </details>
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                className="rounded border border-border px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent"
                onClick={() => {
                  setAddingHost(false);
                  setEditingHostId(null);
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground"
              >
                {editingHostId ? "Update Gateway" : "Save Gateway"}
              </button>
            </div>
          </form>
        ) : null}

        <div className="space-y-2">
          {hosts.map((host) => {
            const probe = probes[host.id];
            const isProbing = probingHostId === host.id;
            const probeError = probe && !probe.ok ? classifyProbeError(probe) : null;
            const discovery = probe
              ? partitionGatewayDiscoveries(host, probe, agents)
              : null;
            const showKeyInput =
              keyEditorHostId === host.id || probeError?.kind === "auth";
            const savingKey = savingKeyHostId === host.id;
            const keyDraft = gatewayKeyDrafts[host.id] ?? "";
            const slugDraft = slugDrafts[host.id] ?? "";
            const slugError = hostSlugErrors[host.id] ?? null;
            const isVerifyingAnyOnHost = verifyingSlugKey?.startsWith(`${host.id}:`) ?? false;

            return (
              <div
                key={host.id}
                className="rounded-[var(--desk-radius)] border border-border bg-background/60 p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-foreground">{host.label}</span>
                    </div>
                    <p className="truncate font-mono text-[11px] text-muted-foreground">
                      {host.hostUrl}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={isProbing}
                      className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-medium hover:bg-accent disabled:opacity-50"
                      onClick={() => void probeHost(host)}
                    >
                      {isProbing ? (
                        <Loader2 size={11} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <Radio size={11} aria-hidden="true" />
                      )}
                      Test
                    </button>
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] hover:bg-accent"
                      onClick={() => {
                        setKeyEditorHostId((current) =>
                          current === host.id ? null : host.id,
                        );
                      }}
                    >
                      <KeyRound size={11} aria-hidden="true" />
                      Set API key
                    </button>
                    <button
                      type="button"
                      aria-label={`Edit gateway ${host.label}`}
                      className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                      onClick={() => startEditHost(host)}
                    >
                      <Pencil size={12} aria-hidden="true" />
                    </button>
                    {host.builtin ? null : (
                      <button
                        type="button"
                        aria-label={`Remove gateway ${host.label}`}
                        className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => removeCustomHost(host.id)}
                      >
                        <X size={12} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {probe ? (
                  <div className="mt-2 space-y-2 border-t border-border/60 pt-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {probe.ok ? (
                        <>
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 size={12} aria-hidden="true" />
                            Online · {probe.latency_ms}ms
                          </span>
                          {probe.models[0] ? (
                            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                              default: {probe.models[0]}
                            </span>
                          ) : null}
                        </>
                      ) : probeError?.kind === "auth" ? (
                        <div className="space-y-0.5">
                          <span className="inline-flex items-center gap-1 font-medium text-[var(--desk-warn)]">
                            <AlertTriangle size={12} aria-hidden="true" />
                            {probe.health_ok
                              ? "Gateway reachable · API key required"
                              : probeError.summary}
                          </span>
                          <p className="text-[10px] text-muted-foreground">
                            Paste the <code className="font-mono">API_SERVER_KEY</code> from that
                            gateway&apos;s <code className="font-mono">~/.hermes/.env</code> file.
                            Use HTTPS or a private mesh (Tailscale, NetBird, or LAN) for remote gateways.
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-0.5">
                          <span className="inline-flex items-center gap-1 text-destructive">
                            <XCircle size={12} aria-hidden="true" />
                            {probe.health_ok
                              ? `Gateway error · ${probeError?.summary ?? "Error"}`
                              : `Offline · ${probeError?.summary ?? "Unreachable"}`}
                          </span>
                          {probeError ? (
                            <p className="text-[10px] text-muted-foreground">{probeError.hint}</p>
                          ) : null}
                        </div>
                      )}
                    </div>

                    {/* One-click Default Agent */}
                    {probe.ok && discovery?.defaultCandidate ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 rounded border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-foreground hover:border-primary"
                          onClick={() => {
                            if (discovery.defaultCandidate) {
                              prefillVerifiedCandidate(
                                host,
                                discovery.defaultCandidate,
                                `Pre-filled default agent from ${host.label}. Confirm Name & Role and click Add Agent.`,
                              );
                            }
                          }}
                        >
                          <Plus size={10} aria-hidden="true" />
                          Add Default Agent
                        </button>
                      </div>
                    ) : null}

                    {/* Opportunistic Verified Profiles from GET /v1/profiles */}
                    {probe.ok && discovery && discovery.verifiedNotInDesk.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[10px] font-medium text-muted-foreground">
                          Verified profiles — Not in Desk:
                        </span>
                        {discovery.verifiedNotInDesk.map((item) => (
                          <button
                            key={item.key}
                            type="button"
                            className="rounded border border-primary/40 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-foreground hover:border-primary"
                            onClick={() =>
                              prefillVerifiedCandidate(
                                host,
                                item,
                                `Pre-filled verified profile "${item.label}" from ${host.label}. Confirm Name & Role and click Add Agent.`,
                              )
                            }
                          >
                            + Add {item.label}
                          </button>
                        ))}
                      </div>
                    ) : null}

                    {/* Universal Inline "Add Agent by Slug" verifier */}
                    {probe.ok ? (
                      <div className="space-y-1">
                        {discovery &&
                        discovery.suggestedLocalSlugs.length === 0 &&
                        discovery.verifiedNotInDesk.length === 0 ? (
                          <div className="space-y-1.5 rounded border border-border/70 bg-card/70 p-2 text-[10px] text-muted-foreground">
                            <p className="text-foreground/90">
                              <strong>Remote gateway tip:</strong> Hermes only auto-lists its
                              default agent on port 8642. Paste one slug or a comma-separated list
                              below to verify and add named profiles.
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 rounded border border-primary/50 bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-foreground hover:border-primary hover:bg-primary/20"
                                onClick={() => askGatewayAgentForSlugs(host)}
                              >
                                <MessageSquare size={10} aria-hidden="true" />
                                Ask Agent for Slugs
                              </button>
                              <span>
                                Opens the Agent Drawer with a ready-to-send prompt so your agent
                                replies with a single pasteable line.
                              </span>
                            </div>
                          </div>
                        ) : null}
                        <form
                          className="flex items-center gap-1.5"
                          onSubmit={(event) => {
                            event.preventDefault();
                            void verifyAndAddSlug(host, slugDraft);
                          }}
                        >
                          <input
                            value={slugDraft}
                            placeholder="One slug or comma list (e.g. diablo, hinata, suiren)"
                            aria-label={`Profile slug on ${host.label}`}
                            onChange={(event) => {
                              const val = event.currentTarget.value;
                              setSlugDrafts((current) => ({ ...current, [host.id]: val }));
                            }}
                            className="min-w-0 flex-1 rounded border border-border bg-card px-2 py-1 font-mono text-[11px] outline-none focus:border-primary"
                          />
                          <button
                            type="submit"
                            disabled={isVerifyingAnyOnHost || slugDraft.trim().length === 0}
                            className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-medium hover:border-primary hover:bg-accent disabled:opacity-50"
                          >
                            {isVerifyingAnyOnHost ? (
                              <Loader2 size={10} className="animate-spin" aria-hidden="true" />
                            ) : (
                              <Plus size={10} aria-hidden="true" />
                            )}
                            Verify &amp; Add
                          </button>
                        </form>
                        {slugError ? (
                          <p role="alert" className="text-[10px] text-destructive">
                            {slugError}
                          </p>
                        ) : null}
                      </div>
                    ) : null}

                    {/* Same-machine Suggested Local Profiles (Unverified until clicked) */}
                    {probe.ok && discovery && discovery.suggestedLocalSlugs.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[10px] text-muted-foreground">
                          Suggested local profiles (click to verify):
                        </span>
                        {discovery.suggestedLocalSlugs.map((slug) => {
                          const busyThis =
                            verifyingSlugKey === `${host.id}:${slug.toLowerCase()}`;
                          return (
                            <button
                              key={slug}
                              type="button"
                              disabled={isVerifyingAnyOnHost}
                              className="inline-flex items-center gap-1 rounded border border-dashed border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-foreground hover:border-primary disabled:opacity-50"
                              onClick={() => void verifyAndAddSlug(host, slug)}
                            >
                              {busyThis ? (
                                <Loader2 size={9} className="animate-spin" aria-hidden="true" />
                              ) : null}
                              {slug}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}

                    {/* Already in Desk */}
                    {discovery && discovery.alreadyInDesk.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[10px] font-medium text-muted-foreground">
                          Already in Desk:
                        </span>
                        {discovery.alreadyInDesk.map((agent) => (
                          <button
                            key={agent.id}
                            type="button"
                            className="rounded border border-border bg-card px-1.5 py-0.5 text-[10px] text-foreground hover:border-primary"
                            onClick={() => startEdit(agent)}
                          >
                            {agent.name}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {showKeyInput ? (
                  <form
                    className="mt-2 flex items-center gap-1.5 border-t border-border/60 pt-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void saveKeyAndReprobe(host);
                    }}
                  >
                    <input
                      type="password"
                      value={keyDraft}
                      placeholder="Paste gateway API_SERVER_KEY…"
                      aria-label={`API key for ${host.label}`}
                      onChange={(event) => {
                        const val = event.currentTarget.value;
                        setGatewayKeyDrafts((current) => ({ ...current, [host.id]: val }));
                      }}
                      className="min-w-0 flex-1 rounded border border-border bg-card px-2 py-1 text-[11px] outline-none focus:border-primary"
                    />
                    <button
                      type="submit"
                      disabled={savingKey}
                      className="shrink-0 rounded bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground disabled:opacity-50"
                    >
                      {savingKey ? "Saving…" : "Save Key & Re-probe"}
                    </button>
                  </form>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>

      {/* Section B: Simple-First Add / Edit Agent Form + Collapsible Advanced */}
      <section className="space-y-2 rounded-[var(--desk-radius)] border border-border bg-background/70 p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold text-foreground">
            {editingId === null ? "Add Hermes Agent" : `Edit ${name || "Agent"}`}
          </h3>
          <div className="flex items-center gap-2">
            {hosts[0] && editingId === null ? (
              <button
                type="button"
                className="text-[11px] text-muted-foreground hover:text-foreground"
                onClick={() => {
                  const first = hosts[0];
                  if (first) {
                    useHostManually(first);
                  }
                }}
              >
                Manual setup
              </button>
            ) : null}
            {editingId !== null ? (
              <button
                type="button"
                className="text-[11px] text-muted-foreground hover:text-foreground"
                onClick={resetForm}
              >
                Cancel edit
              </button>
            ) : null}
          </div>
        </div>

        <form
          className="space-y-2.5"
          onSubmit={(event) => {
            event.preventDefault();
            void saveAgent();
          }}
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="block text-[11px] text-muted-foreground">Name</span>
              <input
                ref={nameInputRef}
                value={name}
                placeholder="Rimuru, Frey, Suiren…"
                onChange={(event) => setName(event.currentTarget.value)}
                className="w-full rounded border border-border bg-card px-2 py-1 text-xs outline-none focus:border-primary"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[11px] text-muted-foreground">Role</span>
              <input
                value={role}
                placeholder="agent, homelab ops, calendar…"
                onChange={(event) => setRole(event.currentTarget.value)}
                className="w-full rounded border border-border bg-card px-2 py-1 text-xs outline-none focus:border-primary"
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
            <div className="space-y-2 rounded border border-border/70 bg-card/50 p-2.5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-muted-foreground">
                    Profile slug (optional)
                  </span>
                  <input
                    value={profile}
                    placeholder="frey"
                    onChange={(event) => {
                      const nextProfile = event.currentTarget.value;
                      setProfile(nextProfile);
                      if (selectedHostBase && !endpointTouched) {
                        setEndpoint(buildAgentEndpoint(selectedHostBase, nextProfile));
                      }
                    }}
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
                <span className="block text-[11px] text-muted-foreground">
                  Endpoint URL (:8642)
                </span>
                <input
                  value={endpoint}
                  onChange={(event) => {
                    setEndpoint(event.currentTarget.value);
                    setEndpointTouched(true);
                  }}
                  className="w-full rounded border border-border bg-card px-2 py-1 font-mono text-xs outline-none focus:border-primary"
                />
              </label>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-muted-foreground">
                    Env file (optional)
                  </span>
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
                  <input
                    type="password"
                    value={apiKey}
                    placeholder={envPath ? "Keep current key" : "Optional override"}
                    onChange={(event) => setApiKey(event.currentTarget.value)}
                    className="w-full rounded border border-border bg-card px-2 py-1 text-xs outline-none focus:border-primary"
                  />
                </label>
              </div>
            </div>
          ) : null}

          {formError ? (
            <p
              role="alert"
              className="rounded bg-destructive/10 px-2 py-1 text-[11px] text-destructive"
            >
              {formError}
            </p>
          ) : null}
          {statusNote ? (
            <p role="status" className="text-[11px] text-primary">
              {statusNote}
            </p>
          ) : null}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="rounded bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50"
            >
              {saving ? "Saving…" : editingId === null ? "Add Agent" : "Save Changes"}
            </button>
          </div>
        </form>
      </section>
      </div>

      {/* Right Column: Desk Agents Roster */}
      <section className="space-y-2 lg:sticky lg:top-0">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Desk Agents ({agents.length})
          </h3>
          {editingId !== null ? (
            <button
              type="button"
              className="text-[11px] text-primary hover:underline"
              onClick={resetForm}
            >
              + New agent
            </button>
          ) : null}
        </div>
        {agents.length === 0 ? (
          <p className="rounded-[var(--desk-radius)] border border-dashed border-border p-3 text-[11px] text-muted-foreground">
            No Desk agents yet. Click <strong>Test</strong> on a gateway on the left to add its
            default agent or verify a named profile slug.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {agents.map((agent) => {
              const hostLabelText = inferHostLabel(agent.endpoint, hosts);
              const health = deriveAgentStatus(agent, hosts, probes);
              const indicator = agentStatusIndicator(health);
              return (
                <li
                  key={agent.id}
                  className={`flex items-center justify-between gap-2 rounded-[var(--desk-radius)] border px-2.5 py-2 ${
                    editingId === agent.id
                      ? "border-primary bg-accent/40"
                      : "border-border bg-background/60"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-block h-2 w-2 shrink-0 rounded-full ${indicator.dotClass}`}
                        title={indicator.label}
                        aria-label={indicator.label}
                      />
                      <span className="font-semibold text-foreground">{agent.name}</span>
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {hostLabelText}
                      </span>
                    </div>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {agent.role}
                      {agent.profile ? ` · profile: ${agent.profile}` : ""}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {inferAgentCapabilities(agent).map((cap) => (
                        <span
                          key={cap}
                          className="rounded bg-accent/60 px-1.5 py-0.5 text-[9px] font-medium text-accent-foreground"
                        >
                          {cap}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Edit ${agent.name}`}
                      className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                      onClick={() => startEdit(agent)}
                    >
                      <Pencil size={12} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${agent.name}`}
                      className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      onClick={() => setConfirmDelete(agent)}
                    >
                      <Trash2 size={12} aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {confirmDelete ? (
        <ConfirmDialog
          title={`Remove ${confirmDelete.name}?`}
          body="This removes the agent from Valdorian Desk and any Conclave seats it occupies."
          confirmLabel="Remove agent"
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => void confirmRemoveAgent(confirmDelete)}
        />
      ) : null}
    </div>
  );
}
