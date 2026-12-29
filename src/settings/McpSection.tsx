import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Cpu,
  FolderSearch,
  KeyRound,
  Lock,
  MessageSquare,
  Plug,
  Radar,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useOpenAgentDrawer } from "../conclave/deskScope";
import { agentStatusIndicator } from "../conclave/GatewayAccordionCard";
import { useHomelabHealth } from "../conclave/homelabHealth";
import {
  deriveAgentStatus,
  groupAgentsByGateway,
} from "../conclave/homelabModel";
import {
  errorMessage,
  useDesk,
  type AgentSummary,
  type AgentTelemetryRow,
  type CreatedAgentToken,
  type CreatedExternalToken,
  type ExternalTokenView,
  type McpAuditEntry,
  type McpTrustPolicyView,
  type McpTrustTier,
} from "../desk";
import { ForgejoBadgeSection } from "./ForgejoBadgeSection";
import { useRoomUiState } from "../desk/roomUiState";
import { sanitizeDiagnosticsText } from "../diagnosticsFormat";
import { listenerErrorMessage } from "../mcpListenerError";
import {
  connectLocalHermesMcpWorkflow,
  formatPairingCode,
  issueRemoteMcpQuickConnect,
  mcpSettingsFailure,
  saveMcpSettings,
} from "../mcpSettings";
import { copySecretWithAutoClear } from "../sync/clipboardGuard";
import { usePairingCountdown } from "../sync/usePairingCountdown";

type SetupTarget = "local" | "remote";

const TRUST_TIER_OPTIONS: readonly {
  readonly id: McpTrustTier;
  readonly label: string;
  readonly description: string;
}[] = [
  {
    id: "standard",
    label: "Standard",
    description: "Reads & writes execute; deletes/confirm tools require in-app approval.",
  },
  {
    id: "boards_calendar_write",
    label: "Boards & Calendar Only",
    description: "Reads allowed; writes restricted to non-destructive Board & Calendar tools.",
  },
  {
    id: "read_only",
    label: "Read-Only",
    description: "Strict read-only mode; all write and confirm tools are denied.",
  },
] as const;

function trustTierLabel(tier: McpTrustTier): string {
  return TRUST_TIER_OPTIONS.find((opt) => opt.id === tier)?.label ?? tier;
}

function formatTelemetryElapsed(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0.0s";
  return `${(ms / 1000).toFixed(1)}s`;
}

const AUDIT_PAGE_SIZE = 25;
const AUDIT_OUTCOME_OPTIONS: readonly string[] = [
  "All",
  "ok",
  "pending",
  "approved",
  "denied",
  "stale",
  "error",
];

function formatAuditTime(iso: string): string {
  if (iso.length >= 19 && iso.includes("T")) {
    return `${iso.slice(0, 19).replace("T", " ")} UTC`;
  }
  return iso;
}

function auditOutcomeBadgeClass(outcome: string): string {
  switch (outcome) {
    case "ok":
    case "approved":
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    case "pending":
      return "border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-200";
    case "denied":
    case "error":
      return "border-destructive/40 bg-destructive/10 text-destructive";
    case "stale":
      return "border-border bg-muted text-muted-foreground";
    default:
      return "border-border bg-muted text-foreground";
  }
}

function buildHermesMcpSnippet(url: string, target: SetupTarget): string {
  const tokenPlaceholder =
    target === "local"
      ? "<PASTE_TOKEN_FROM_~/.config/valdorian-desk/mcp-token>"
      : "${VALDORIAN_DESK_MCP_TOKEN}";
  return [
    "mcp_servers:",
    "  valdorian-desk:",
    `    url: "${url}"`,
    "    headers:",
    `      Authorization: "Bearer ${tokenPlaceholder}"`,
  ].join("\n");
}

function buildAgentSetupPrompt(url: string, target: SetupTarget): string {
  if (target === "local") {
    return [
      "Connect yourself to my local Valdorian Desk MCP server on this same computer:",
      `1. Endpoint URL: ${url}`,
      "2. Read the 64-character bearer token directly from ~/.config/valdorian-desk/mcp-token on this machine (do NOT print or echo the token in chat).",
      "3. Add or update `mcp_servers.valdorian-desk` in ~/.hermes/config.yaml with that URL and `Authorization: Bearer <token>` header, then reload MCP.",
      "4. Confirm once `valdorian-desk` is connected and list my Valdorian Desk boards to prove it works.",
    ].join("\n");
  }
  return [
    "Connect yourself to my remote Valdorian Desk MCP server over our mesh VPN:",
    `1. Endpoint URL: ${url}`,
    '2. Add or update `mcp_servers.valdorian-desk` in ~/.hermes/config.yaml with that URL and header `Authorization: "Bearer ${VALDORIAN_DESK_MCP_TOKEN}"`.',
    "3. Check whether `VALDORIAN_DESK_MCP_TOKEN` is already set in your `~/.hermes/.env` (do NOT print any token values in chat).",
    "4. If it is missing, give me the exact one-line shell command inside a fenced ```bash code block to copy `~/.config/valdorian-desk/mcp-token` from my desktop into `VALDORIAN_DESK_MCP_TOKEN` on your host without printing the token. If it is already set, reload MCP and list my Valdorian Desk boards to prove it works.",
  ].join("\n");
}

export function McpSection() {
  const desk = useDesk();
  const openAgentDrawer = useOpenAgentDrawer();
  const { state: roomUiState, toggleMcpGateway } = useRoomUiState();
  const { hosts: homelabHosts, hostProbes: homelabProbes } = useHomelabHealth();
  const [port, setPort] = useState("14210");
  const [bind, setBind] = useState("");
  const [savedPort, setSavedPort] = useState("14210");
  const [savedBind, setSavedBind] = useState("");
  const [detectedIps, setDetectedIps] = useState<string[]>([]);
  const [detecting, setDetecting] = useState(false);
  const [detectNote, setDetectNote] = useState<string | null>(null);
  const [listenerError, setListenerError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [setupTarget, setSetupTarget] = useState<SetupTarget>("local");
  const [showAdvancedSetup, setShowAdvancedSetup] = useState(false);
  const [connectingLocal, setConnectingLocal] = useState(false);
  const [connectNote, setConnectNote] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [pairingBusy, setPairingBusy] = useState(false);
  const { secondsLeft: pairingSecondsLeft, start: startPairingCountdown } = usePairingCountdown(
    () => setPairingCode(null),
  );

  // Phase 11: MCP Trust Policy, Per-Agent Tokens & Telemetry
  const [showTrustPolicy, setShowTrustPolicy] = useState(false);
  const [showTelemetry, setShowTelemetry] = useState(false);
  const [trustPolicy, setTrustPolicy] = useState<McpTrustPolicyView | null>(null);
  const [trustBusy, setTrustBusy] = useState(false);
  const [trustError, setTrustError] = useState<string | null>(null);
  const [trustNote, setTrustNote] = useState<string | null>(null);
  const [registeredAgents, setRegisteredAgents] = useState<AgentSummary[]>([]);
  const [agentTierChoices, setAgentTierChoices] = useState<Record<number, McpTrustTier>>({});
  const [createdToken, setCreatedToken] = useState<{
    agentName: string;
    result: CreatedAgentToken;
  } | null>(null);
  const [telemetryRows, setTelemetryRows] = useState<AgentTelemetryRow[]>([]);
  const [telemetryLoading, setTelemetryLoading] = useState(false);
  const [confirmRevokeAgentId, setConfirmRevokeAgentId] = useState<number | null>(null);
  const [expandedTokenAgentId, setExpandedTokenAgentId] = useState<number | null>(null);

  // Wave 3 (#213): External Harness MCP Tokens
  const [externalLabel, setExternalLabel] = useState("");
  const [externalTier, setExternalTier] = useState<McpTrustTier>("read_only");
  const [externalBusy, setExternalBusy] = useState(false);
  const [externalError, setExternalError] = useState<string | null>(null);
  const [externalNote, setExternalNote] = useState<string | null>(null);
  const [createdExternalToken, setCreatedExternalToken] = useState<CreatedExternalToken | null>(
    null,
  );
  const [confirmRevokeExternalId, setConfirmRevokeExternalId] = useState<string | null>(null);

  // Wave 3 Slice 4: Opt-in read-only vault toggle & paginated MCP Audit Log Viewer
  const [vaultReadBusy, setVaultReadBusy] = useState(false);
  const [vaultReadError, setVaultReadError] = useState<string | null>(null);
  const [vaultReadNote, setVaultReadNote] = useState<string | null>(null);

  const [showAuditLog, setShowAuditLog] = useState(false);
  const [auditRows, setAuditRows] = useState<McpAuditEntry[]>([]);
  const [auditActors, setAuditActors] = useState<string[]>([]);
  const [auditOutcome, setAuditOutcome] = useState<string>("All");
  const [auditActor, setAuditActor] = useState<string>("All");
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditLoadingMore, setAuditLoadingMore] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditHasMore, setAuditHasMore] = useState(false);
  const auditRequestSeqRef = useRef(0);

  const agentGatewayGroups = useMemo(
    () => groupAgentsByGateway(registeredAgents, homelabHosts),
    [homelabHosts, registeredAgents],
  );

  const loadTrustAndTelemetry = useCallback(async () => {
    setTelemetryLoading(true);
    try {
      const [policy, agentsList, telemetry] = await Promise.all([
        desk.mcpTrustGetPolicy().catch(() => null),
        desk.listAgents().catch((): AgentSummary[] => []),
        desk.agentTelemetrySummary().catch((): AgentTelemetryRow[] => []),
      ]);
      if (policy) {
        setTrustPolicy(policy);
      }
      setRegisteredAgents(agentsList);
      setTelemetryRows(telemetry);
    } finally {
      setTelemetryLoading(false);
    }
  }, [desk]);

  useEffect(() => {
    void loadTrustAndTelemetry();
  }, [loadTrustAndTelemetry]);

  const loadAuditLog = useCallback(
    async (
      mode: "reset" | "older",
      outcomeFilter: string,
      actorFilter: string,
      beforeId?: number,
    ) => {
      const seq = auditRequestSeqRef.current + 1;
      auditRequestSeqRef.current = seq;
      if (mode === "reset") {
        setAuditLoading(true);
      } else {
        setAuditLoadingMore(true);
      }
      setAuditError(null);
      const outcomeParam = outcomeFilter === "All" ? null : outcomeFilter;
      const actorParam = actorFilter === "All" ? null : actorFilter;
      try {
        if (mode === "reset") {
          const [rows, actors] = await Promise.all([
            desk.listMcpAuditLog({
              limit: AUDIT_PAGE_SIZE,
              outcome: outcomeParam,
              actor: actorParam,
            }),
            desk.listMcpAuditActors().catch((): string[] => []),
          ]);
          if (auditRequestSeqRef.current !== seq) {
            return;
          }
          setAuditRows(rows);
          setAuditActors(actors);
          setAuditHasMore(rows.length === AUDIT_PAGE_SIZE);
        } else {
          const rows = await desk.listMcpAuditLog({
            limit: AUDIT_PAGE_SIZE,
            beforeId: beforeId ?? null,
            outcome: outcomeParam,
            actor: actorParam,
          });
          if (auditRequestSeqRef.current !== seq) {
            return;
          }
          setAuditRows((prev) => {
            const seen = new Set(prev.map((row) => row.id));
            return [...prev, ...rows.filter((row) => !seen.has(row.id))];
          });
          setAuditHasMore(rows.length === AUDIT_PAGE_SIZE);
        }
      } catch (err: unknown) {
        if (auditRequestSeqRef.current !== seq) {
          return;
        }
        setAuditError(sanitizeDiagnosticsText(errorMessage(err)));
      } finally {
        if (auditRequestSeqRef.current === seq) {
          if (mode === "reset") {
            setAuditLoading(false);
          } else {
            setAuditLoadingMore(false);
          }
        }
      }
    },
    [desk],
  );

  useEffect(() => {
    if (!showAuditLog) {
      return;
    }
    void loadAuditLog("reset", auditOutcome, auditActor);
  }, [auditActor, auditOutcome, loadAuditLog, showAuditLog]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      desk.deskSettings(),
      desk
        .mcpListenerError()
        .then((raw) => {
          const msg = listenerErrorMessage(raw);
          return msg ? sanitizeDiagnosticsText(msg) : null;
        })
        .catch(() => null),
      desk.detectMeshBindIps().catch((): string[] => []),
    ])
      .then(([settings, err, meshIps]) => {
        if (cancelled) {
          return;
        }
        const p = String(settings.mcp_port);
        const b = settings.netbird_bind_ip ?? "";
        setPort(p);
        setBind(b);
        setSavedPort(p);
        setSavedBind(b);
        setListenerError(err);
        setDetectedIps(meshIps);
        if (b.trim().length > 0) {
          setSetupTarget("remote");
        }
      })
      .catch(() => {
        // Browser preview keeps the default port on the form.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function save() {
    setBusy(true);
    setStatus(null);
    try {
      const saved = await saveMcpSettings(desk, port, bind);
      const p = String(saved.mcp_port);
      const b = saved.netbird_bind_ip ?? "";
      setPort(p);
      setBind(b);
      setSavedPort(p);
      setSavedBind(b);
      if (b.trim().length > 0) {
        setSetupTarget("remote");
      }
      const rawErr = listenerErrorMessage(await desk.mcpListenerError().catch(() => null));
      const err = rawErr ? sanitizeDiagnosticsText(rawErr) : null;
      setListenerError(err);
      setStatus(err ? `Saved, but listener reported: ${err}` : "MCP listener saved and rebound.");
    } catch (err: unknown) {
      setStatus(mcpSettingsFailure(err));
    } finally {
      setBusy(false);
    }
  }

  async function detectMeshIps() {
    setDetecting(true);
    setDetectNote(null);
    try {
      const ips = await desk.detectMeshBindIps();
      setDetectedIps(ips);
      if (ips.length === 0) {
        setDetectNote(
          "No Tailscale or NetBird (100.x.x.x mesh) interface detected on this machine.",
        );
      } else if (ips.length === 1) {
        setBind(ips[0]);
        setDetectNote(`Detected ${ips[0]} on this computer. Click Save & Rebind to open it.`);
      } else {
        setDetectNote(`Detected ${ips.length} mesh IPs on this computer — click one below.`);
      }
    } catch {
      setDetectNote("Could not detect local mesh interfaces.");
    } finally {
      setDetecting(false);
    }
  }

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1800);
    } catch {
      setStatus("Could not access clipboard.");
    }
  }

  const localUrl = `http://127.0.0.1:${savedPort}/mcp`;
  const remoteUrl =
    savedBind.trim().length > 0 ? `http://${savedBind.trim()}:${savedPort}/mcp` : null;
  const activeSetupUrl = setupTarget === "remote" && remoteUrl ? remoteUrl : localUrl;
  const snippet = buildHermesMcpSnippet(activeSetupUrl, setupTarget);

  function handSetupToAgent() {
    openAgentDrawer(buildAgentSetupPrompt(activeSetupUrl, setupTarget));
  }

  async function autoConnectLocalHermes() {
    setConnectingLocal(true);
    setConnectNote(null);
    setConnectError(null);
    try {
      const parsedPort = Number.parseInt(savedPort, 10);
      const res = await connectLocalHermesMcpWorkflow({
        desk,
        port: Number.isFinite(parsedPort) ? parsedPort : 14210,
      });
      if (res.ok) {
        setConnectNote(res.message);
      } else {
        setConnectError(res.error);
      }
    } finally {
      setConnectingLocal(false);
    }
  }

  async function copyMcpTokenOnce() {
    setConnectNote(null);
    setConnectError(null);
    try {
      const token = await desk.readMcpTokenForCopy();
      const copied = await copySecretWithAutoClear(token, 60_000);
      if (!copied.ok) {
        setConnectError(copied.error ?? "Could not copy bearer token.");
        return;
      }
      setCopiedKey("token");
      setConnectNote(
        "Bearer token copied to clipboard (auto-clears in 60s). Paste it into VALDORIAN_DESK_MCP_TOKEN on your remote host's ~/.hermes/.env (never paste it into chat).",
      );
      window.setTimeout(() => {
        setCopiedKey((current) => (current === "token" ? null : current));
      }, 2200);
    } catch (err: unknown) {
      setConnectError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    }
  }

  async function quickConnectRemoteAgent() {
    if (!remoteUrl || !savedBind.trim()) {
      setConnectError(
        "Save this computer's Mesh VPN IP in Step 1 first so your remote agent knows where to pair.",
      );
      return;
    }
    setPairingBusy(true);
    setConnectNote(null);
    setConnectError(null);
    try {
      const res = await issueRemoteMcpQuickConnect({
        desk,
        bindIp: savedBind.trim(),
        port: Number(savedPort),
        confirmed: true,
        skipSaveAndRebind: true,
      });
      if (!res.ok) {
        setConnectError(sanitizeDiagnosticsText(res.error));
        return;
      }
      const secs = Math.max(1, Math.round((res.expiresAtMs - Date.now()) / 1000));
      setPairingCode(res.code);
      startPairingCountdown(secs);
      setConnectNote(
        `Quick Connect code ${res.formattedCode} active for ${secs}s (single-use). Send the pre-filled prompt in the Agent Drawer to pair.`,
      );
      openAgentDrawer(res.prompt);
    } catch (err: unknown) {
      setConnectError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setPairingBusy(false);
    }
  }

  function testMcpInAgentDrawer() {
    openAgentDrawer(
      "Use the `valdorian-desk` MCP server to list my Valdorian Desk boards and tell me how many boards you see.",
    );
  }

  async function handleSetGlobalTier(tier: McpTrustTier) {
    setTrustBusy(true);
    setTrustError(null);
    setTrustNote(null);
    try {
      const updated = await desk.mcpTrustSetGlobalTier(tier);
      setTrustPolicy(updated);
      setTrustNote(`Global MCP trust policy updated to ${trustTierLabel(tier)}.`);
    } catch (err: unknown) {
      setTrustError(sanitizeDiagnosticsText(errorMessage(err)));
    } finally {
      setTrustBusy(false);
    }
  }

  async function handleToggleAllowVaultRead() {
    if (!trustPolicy || vaultReadBusy) {
      return;
    }
    const nextEnabled = !trustPolicy.allowVaultRead;
    setVaultReadBusy(true);
    setVaultReadError(null);
    setVaultReadNote(null);
    try {
      const updated = await desk.mcpTrustSetAllowVaultRead(nextEnabled);
      setTrustPolicy(updated);
      setVaultReadNote(
        updated.allowVaultRead
          ? "Read-only MCP vault access enabled."
          : "Read-only MCP vault access disabled.",
      );
    } catch (err: unknown) {
      setVaultReadError(sanitizeDiagnosticsText(errorMessage(err)));
    } finally {
      setVaultReadBusy(false);
    }
  }

  async function handleGenerateAgentToken(agent: AgentSummary) {
    const tier: McpTrustTier = agentTierChoices[agent.id] ?? "read_only";
    setTrustBusy(true);
    setTrustError(null);
    setTrustNote(null);
    try {
      const result = await desk.mcpTrustCreateAgentToken(agent.id, tier);
      setCreatedToken({ agentName: agent.name, result });
      const refreshed = await desk.mcpTrustGetPolicy();
      setTrustPolicy(refreshed);
    } catch (err: unknown) {
      setTrustError(sanitizeDiagnosticsText(errorMessage(err)));
    } finally {
      setTrustBusy(false);
    }
  }

  async function handleRevokeAgentToken(agent: AgentSummary) {
    setTrustBusy(true);
    setTrustError(null);
    setTrustNote(null);
    try {
      await desk.mcpTrustRevokeAgentToken(agent.id);
      if (createdToken?.result.agentId === agent.id) {
        setCreatedToken(null);
      }
      const refreshed = await desk.mcpTrustGetPolicy();
      setTrustPolicy(refreshed);
      setTrustNote(`Revoked per-agent MCP token for ${agent.name}.`);
    } catch (err: unknown) {
      setTrustError(sanitizeDiagnosticsText(errorMessage(err)));
    } finally {
      setTrustBusy(false);
    }
  }

  async function handleCopyCreatedAgentToken() {
    if (!createdToken) return;
    const copied = await copySecretWithAutoClear(createdToken.result.token, 60_000);
    if (!copied.ok) {
      setTrustError(copied.error ?? "Could not copy agent token.");
      return;
    }
    setCopiedKey("agent-token-once");
    setTrustNote("Per-agent bearer token copied (clipboard auto-clears in 60s).");
    window.setTimeout(() => {
      setCopiedKey((current) => (current === "agent-token-once" ? null : current));
    }, 2000);
  }

  async function handleCreateExternalToken() {
    const trimmed = externalLabel.trim();
    if (trimmed.length === 0) {
      setExternalError("Enter a label for the external harness token.");
      return;
    }
    if (trimmed.length > 64) {
      setExternalError("Token label must be 64 characters or fewer.");
      return;
    }
    setExternalBusy(true);
    setExternalError(null);
    setExternalNote(null);
    try {
      const created = await desk.mcpTrustCreateExternalToken(trimmed, externalTier);
      setCreatedExternalToken(created);
      setExternalLabel("");
      const refreshed = await desk.mcpTrustGetPolicy();
      setTrustPolicy(refreshed);
    } catch (err: unknown) {
      setExternalError(sanitizeDiagnosticsText(errorMessage(err)));
    } finally {
      setExternalBusy(false);
    }
  }

  async function handleRevokeExternalToken(rec: ExternalTokenView) {
    setExternalBusy(true);
    setExternalError(null);
    setExternalNote(null);
    try {
      await desk.mcpTrustRevokeExternalToken(rec.id);
      if (createdExternalToken?.record.id === rec.id) {
        setCreatedExternalToken(null);
      }
      const refreshed = await desk.mcpTrustGetPolicy();
      setTrustPolicy(refreshed);
      setExternalNote(`Revoked external MCP token "${rec.label}".`);
    } catch (err: unknown) {
      setExternalError(sanitizeDiagnosticsText(errorMessage(err)));
    } finally {
      setExternalBusy(false);
    }
  }

  async function handleCopyCreatedExternalToken() {
    if (!createdExternalToken) return;
    const copied = await copySecretWithAutoClear(createdExternalToken.token, 60_000);
    if (!copied.ok) {
      setExternalError(copied.error ?? "Could not copy external token.");
      return;
    }
    setCopiedKey("external-token-once");
    setExternalNote("External MCP token copied (clipboard auto-clears in 60s).");
    window.setTimeout(() => {
      setCopiedKey((current) => (current === "external-token-once" ? null : current));
    }, 2000);
  }

  return (
    <section className="settings-block space-y-2">
      <h2>Desk MCP</h2>
      <p className="text-xs text-muted-foreground">
        Give your Hermes agents permission to read and act inside Valdorian Desk.
      </p>

      <div className="w-full max-w-5xl space-y-5 rounded-[var(--desk-radius)] border border-border bg-card p-5 text-xs">
        {/* Overview + live status */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/60 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Cpu size={14} className="text-primary" aria-hidden="true" />
              <span className="text-sm font-medium text-foreground">
                How Desk MCP Works (3 Simple Steps)
              </span>
            </div>
            <p className="max-w-3xl text-[11px] leading-relaxed text-muted-foreground">
              <strong>Hermes &amp; Homelab (:8642)</strong> lets Desk chat <em>to</em> your agents.{" "}
              <strong>Desk MCP (:{savedPort})</strong> is the front door on <em>this</em> computer
              that lets your agents read and update Valdorian Desk (<strong>89 tools</strong> across
              Boards — including multi-assignees, live Kanban mirroring, and{" "}
              <code className="font-mono">move_board_card_to_board</code> — Calendar with event
              durations, Focus with <code className="font-mono">reorder_focus_lines</code>, Lyceum,
              Library, and Conclave, with an in-app approval dialog before any delete).
            </p>
          </div>
          {listenerError ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-destructive/40 bg-destructive/10 px-2.5 py-1 text-[11px] font-medium text-destructive">
              <AlertTriangle size={12} aria-hidden="true" />
              Listener error
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 size={12} aria-hidden="true" />
              Listening on :{savedPort}
            </span>
          )}
        </div>

        {listenerError ? (
          <div
            role="alert"
            className="rounded border border-destructive/40 bg-destructive/10 px-3 py-2 text-[11px] text-destructive"
          >
            {listenerError}
          </div>
        ) : null}

        {/* STEP 1 */}
        <div className="space-y-3 rounded border border-border/80 bg-background/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-foreground">
                Step 1 · Open Desk MCP on this computer
              </div>
              <p className="text-[11px] text-muted-foreground">
                Local Hermes on this same machine works out of the box on{" "}
                <code className="font-mono">127.0.0.1</code>. If you also run Hermes on another
                computer (homelab, VPS, or second PC), enter <strong>this computer&apos;s</strong>{" "}
                Tailscale or NetBird IP once — every remote Hermes machine on your mesh can share
                that single door.
              </p>
            </div>
          </div>

          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-foreground">MCP Port</span>
                <input
                  value={port}
                  aria-label="MCP port"
                  inputMode="numeric"
                  onChange={(event) => setPort(event.currentTarget.value)}
                  className="w-full rounded border border-border bg-card px-2.5 py-1.5 font-mono text-xs focus-visible:outline-none focus-visible:border-primary"
                />
              </label>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="desk-mcp-mesh-ip"
                    className="block text-[11px] font-medium text-foreground"
                  >
                    This computer&apos;s Mesh VPN IP (Tailscale / NetBird)
                  </label>
                  <button
                    type="button"
                    disabled={detecting}
                    onClick={() => void detectMeshIps()}
                    className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-foreground hover:border-primary hover:bg-accent disabled:opacity-50"
                  >
                    <Radar size={10} aria-hidden="true" />
                    {detecting ? "Detecting..." : "Detect IP"}
                  </button>
                </div>
                <input
                  id="desk-mcp-mesh-ip"
                  value={bind}
                  aria-label="Mesh VPN bind address"
                  placeholder="Optional · 100.x.x.x (Tailscale / NetBird IP)"
                  onChange={(event) => setBind(event.currentTarget.value)}
                  className="w-full rounded border border-border bg-card px-2.5 py-1.5 font-mono text-xs focus-visible:outline-none focus-visible:border-primary"
                />
              </div>
            </div>

            {detectedIps.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                <span>Detected on this computer:</span>
                {detectedIps.map((ip) => (
                  <button
                    key={ip}
                    type="button"
                    onClick={() => setBind(ip)}
                    className="rounded border border-primary/40 bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-medium text-foreground hover:border-primary"
                  >
                    Use {ip}
                  </button>
                ))}
              </div>
            ) : null}

            {detectNote ? <p className="text-[10px] text-muted-foreground">{detectNote}</p> : null}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={busy}
                className="rounded border border-primary bg-primary/15 px-3 py-1.5 text-xs font-medium text-foreground hover:bg-primary/25 disabled:opacity-50"
              >
                {busy ? "Saving..." : "Save & Rebind"}
              </button>
              {status ? <span className="text-[11px] text-muted-foreground">{status}</span> : null}
            </div>
          </form>

          {/* Active Endpoints */}
          <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-2 rounded border border-border bg-card px-3 py-2">
              <div className="min-w-0">
                <div className="text-[10px] font-medium text-muted-foreground">
                  Same-Machine Endpoint
                </div>
                <code className="block truncate font-mono text-[11px] text-foreground">
                  {localUrl}
                </code>
              </div>
              <button
                type="button"
                className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[10px] font-medium hover:border-primary hover:bg-accent"
                onClick={() => void copyText("local", localUrl)}
              >
                {copiedKey === "local" ? (
                  <Check size={11} aria-hidden="true" />
                ) : (
                  <Copy size={11} aria-hidden="true" />
                )}
                {copiedKey === "local" ? "Copied" : "Copy"}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 rounded border border-border bg-card px-3 py-2">
              <div className="min-w-0">
                <div className="text-[10px] font-medium text-muted-foreground">
                  Remote Mesh Endpoint (Tailscale / NetBird)
                </div>
                {remoteUrl ? (
                  <code className="block truncate font-mono text-[11px] text-foreground">
                    {remoteUrl}
                  </code>
                ) : (
                  <span className="block text-[11px] text-muted-foreground">
                    Not enabled — click Detect IP above if using remote Hermes
                  </span>
                )}
              </div>
              {remoteUrl ? (
                <button
                  type="button"
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[10px] font-medium hover:border-primary hover:bg-accent"
                  onClick={() => void copyText("remote", remoteUrl)}
                >
                  {copiedKey === "remote" ? (
                    <Check size={11} aria-hidden="true" />
                  ) : (
                    <Copy size={11} aria-hidden="true" />
                  )}
                  {copiedKey === "remote" ? "Copied" : "Copy"}
                </button>
              ) : null}
            </div>
          </div>
        </div>

        {/* STEP 2 */}
        <div className="space-y-3 rounded border border-border/80 bg-background/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-foreground">
                Step 2 · Hand the MCP setup to your Hermes agent
              </div>
              <p className="text-[11px] text-muted-foreground">
                Instead of editing YAML by hand, send your Hermes agent a ready-made setup prompt in
                the Agent Drawer. Your secret bearer token stays on disk (
                <code className="font-mono">~/.config/valdorian-desk/mcp-token</code>) and is never
                pasted into chat history.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-muted-foreground">Where is Hermes running?</span>
            <button
              type="button"
              onClick={() => setSetupTarget("local")}
              className={`rounded border px-2.5 py-1 text-[11px] font-medium ${
                setupTarget === "local"
                  ? "border-primary bg-primary/15 text-foreground"
                  : "border-border bg-card text-muted-foreground hover:text-foreground"
              }`}
            >
              This computer
            </button>
            <button
              type="button"
              onClick={() => setSetupTarget("remote")}
              className={`rounded border px-2.5 py-1 text-[11px] font-medium ${
                setupTarget === "remote"
                  ? "border-primary bg-primary/15 text-foreground"
                  : "border-border bg-card text-muted-foreground hover:text-foreground"
              }`}
            >
              Remote machine (Tailscale / NetBird)
            </button>
          </div>

          {setupTarget === "remote" && !remoteUrl ? (
            <p className="text-[11px] text-[var(--desk-warn)]">
              Tip: Save this computer&apos;s Mesh VPN IP in Step 1 first so the prompt includes your
              remote <code className="font-mono">100.x.x.x</code> URL.
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            {setupTarget === "local" ? (
              <button
                type="button"
                disabled={connectingLocal}
                onClick={() => void autoConnectLocalHermes()}
                className="inline-flex items-center gap-1.5 rounded border border-primary bg-primary/15 px-3 py-1.5 text-xs font-medium text-foreground hover:bg-primary/25 disabled:opacity-50"
              >
                <Plug size={12} aria-hidden="true" />
                {connectingLocal ? "Connecting..." : "Auto-Connect Local Hermes (1-Click)"}
              </button>
            ) : (
              <button
                type="button"
                disabled={pairingBusy || !remoteUrl}
                onClick={() => void quickConnectRemoteAgent()}
                className="inline-flex items-center gap-1.5 rounded border border-primary bg-primary/15 px-3 py-1.5 text-xs font-medium text-foreground hover:bg-primary/25 disabled:opacity-50"
              >
                <Plug size={12} aria-hidden="true" />
                {pairingBusy ? "Generating..." : "Quick Connect Remote Agent (5-Min Code)"}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowAdvancedSetup((prev) => !prev)}
              className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
            >
              {showAdvancedSetup ? (
                <ChevronDown size={12} aria-hidden="true" />
              ) : (
                <ChevronRight size={12} aria-hidden="true" />
              )}
              {showAdvancedSetup ? "Hide advanced / manual options" : "Advanced / manual setup"}
            </button>
          </div>

          {pairingCode && pairingSecondsLeft > 0 ? (
            <div className="flex flex-wrap items-center gap-3 rounded border border-primary/40 bg-primary/10 px-3 py-2 text-xs">
              <span className="font-medium text-foreground">Quick Connect Code:</span>
              <code className="rounded bg-card px-2 py-0.5 font-mono text-sm font-bold tracking-widest text-foreground">
                {formatPairingCode(pairingCode)}
              </code>
              <span className="text-[11px] text-muted-foreground">
                Expires in {Math.floor(pairingSecondsLeft / 60)}:
                {String(pairingSecondsLeft % 60).padStart(2, "0")} · single-use · max 3 tries
              </span>
            </div>
          ) : null}

          {connectNote ? (
            <p className="rounded border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-700 dark:text-emerald-300">
              {connectNote}
            </p>
          ) : null}
          {connectError ? (
            <p
              role="alert"
              className="rounded border border-destructive/40 bg-destructive/10 px-3 py-2 text-[11px] text-destructive"
            >
              {connectError}
            </p>
          ) : null}

          {showAdvancedSetup ? (
            <div className="space-y-2.5 rounded border border-border/70 bg-card/60 p-3">
              <p className="text-[10px] text-muted-foreground">
                Alternative manual options (only needed if you prefer configuring Hermes yourself):
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handSetupToAgent}
                  className="inline-flex items-center gap-1.5 rounded border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground hover:border-primary hover:bg-accent"
                >
                  <MessageSquare size={12} aria-hidden="true" />
                  Manual Agent Prompt
                </button>
                {setupTarget === "remote" ? (
                  <button
                    type="button"
                    onClick={() => void copyMcpTokenOnce()}
                    className="inline-flex items-center gap-1.5 rounded border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground hover:border-primary hover:bg-accent"
                  >
                    {copiedKey === "token" ? (
                      <Check size={12} aria-hidden="true" />
                    ) : (
                      <KeyRound size={12} aria-hidden="true" />
                    )}
                    {copiedKey === "token" ? "Token Copied" : "Copy MCP Token"}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => void copyText("snippet", snippet)}
                  className="inline-flex items-center gap-1 rounded border border-border bg-card px-2.5 py-1 text-[11px] font-medium hover:border-primary hover:bg-accent"
                >
                  {copiedKey === "snippet" ? (
                    <Check size={12} aria-hidden="true" />
                  ) : (
                    <Copy size={12} aria-hidden="true" />
                  )}
                  {copiedKey === "snippet" ? "Copied YAML" : "Copy Manual YAML"}
                </button>
              </div>
              <pre className="overflow-x-auto rounded border border-border bg-background/80 p-3 font-mono text-[11px] leading-relaxed text-foreground">
                {snippet}
              </pre>
            </div>
          ) : null}
        </div>

        {/* STEP 3 */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-border/80 bg-background/40 p-4">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <ShieldCheck size={13} className="text-primary" aria-hidden="true" />
              Step 3 · Verify agent control
            </div>
            <p className="text-[11px] text-muted-foreground">
              Once your agent confirms MCP is reloaded, run a quick read test. If it lists your real
              boards, all 89 Desk MCP tools (including multi-assignees, Kanban mirroring, cross-board
              transfers, Focus line reordering, and Calendar durations) are live.
            </p>
          </div>
          <button
            type="button"
            onClick={testMcpInAgentDrawer}
            className="inline-flex shrink-0 items-center gap-1.5 rounded border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary hover:bg-accent"
          >
            <Sparkles size={12} aria-hidden="true" />
            Test MCP in Agent Drawer
          </button>
        </div>

        {/* MCP TRUST POLICY & PER-AGENT TOKENS */}
        <div className="rounded border border-border/80 bg-background/40">
          <button
            type="button"
            aria-expanded={showTrustPolicy}
            onClick={() => setShowTrustPolicy((prev) => !prev)}
            className="flex w-full flex-wrap items-start justify-between gap-2 p-4 text-left hover:bg-accent/30"
          >
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                {showTrustPolicy ? (
                  <ChevronDown size={13} className="text-muted-foreground" aria-hidden="true" />
                ) : (
                  <ChevronRight size={13} className="text-muted-foreground" aria-hidden="true" />
                )}
                <Lock size={13} className="text-primary" aria-hidden="true" />
                MCP Trust Policy &amp; Per-Agent Tokens
              </div>
              <p className="pl-5 text-[11px] text-muted-foreground">
                Enforce least-privilege tool access globally or bind individual Hermes agents to
                dedicated copy-once SHA-256 tokens.
              </p>
            </div>
            {trustPolicy ? (
              <span className="rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5 text-[10px] font-medium text-foreground">
                Global: {trustTierLabel(trustPolicy.globalTier)}
              </span>
            ) : null}
          </button>

          {showTrustPolicy ? (
            <div className="space-y-4 border-t border-border/60 p-4">

          <div
            role="radiogroup"
            aria-label="Global MCP Trust Tier"
            className="grid grid-cols-1 gap-2 sm:grid-cols-3"
          >
            {TRUST_TIER_OPTIONS.map((opt) => {
              const active = (trustPolicy?.globalTier ?? "standard") === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  disabled={trustBusy}
                  aria-checked={active}
                  onClick={() => void handleSetGlobalTier(opt.id)}
                  className={`flex flex-col items-start gap-1 rounded border p-3 text-left transition-colors disabled:opacity-50 ${
                    active
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground"
                  }`}
                >
                  <span className="text-xs font-semibold text-foreground">{opt.label}</span>
                  <span className="text-[10px] leading-snug text-muted-foreground">
                    {opt.description}
                  </span>
                </button>
              );
            })}
          </div>

          {createdToken ? (
            <div
              role="region"
              aria-label="Copy-once per-agent MCP token"
              className="space-y-2 rounded border border-amber-500/50 bg-amber-500/10 p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-foreground">
                    Copy-Once Token for {createdToken.agentName} ({trustTierLabel(createdToken.result.tier)})
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    This plaintext bearer token is shown once and never stored. Only its SHA-256
                    digest is saved on disk. Closing this banner clears it permanently.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close and clear token"
                  onClick={() => setCreatedToken(null)}
                  className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 overflow-x-auto rounded border border-border bg-card px-2.5 py-1.5 font-mono text-[11px] text-foreground select-all">
                  {createdToken.result.token}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyCreatedAgentToken()}
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-primary bg-primary/15 px-2.5 py-1.5 text-[11px] font-medium text-foreground hover:bg-primary/25"
                >
                  {copiedKey === "agent-token-once" ? (
                    <Check size={12} aria-hidden="true" />
                  ) : (
                    <Copy size={12} aria-hidden="true" />
                  )}
                  {copiedKey === "agent-token-once" ? "Copied (60s)" : "Copy Token"}
                </button>
                <button
                  type="button"
                  onClick={() => setCreatedToken(null)}
                  className="rounded border border-border bg-card px-2.5 py-1.5 text-[11px] font-medium hover:bg-accent"
                >
                  Done &amp; Clear
                </button>
              </div>
            </div>
          ) : null}

          {trustNote ? (
            <p className="rounded border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[11px] text-emerald-700 dark:text-emerald-300">
              {trustNote}
            </p>
          ) : null}
          {trustError ? (
            <p
              role="alert"
              className="rounded border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-[11px] text-destructive"
            >
              {trustError}
            </p>
          ) : null}

          <div className="space-y-2.5">
            <div className="text-[11px] font-semibold text-foreground">
              Per-Agent Scoped Tokens ({trustPolicy?.agentTokens.length ?? 0} active)
            </div>
            {registeredAgents.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">
                No Hermes agents registered yet. Add an agent in Chat / Gateways to issue scoped
                tokens.
              </p>
            ) : (
              <div className="space-y-2.5">
                {agentGatewayGroups.map((group) => {
                  const isCollapsed = roomUiState.collapsedMcpGateways[group.key] === true;
                  const activeCountInGroup = group.agents.filter((agent) =>
                    trustPolicy?.agentTokens.some((t) => t.agentId === agent.id),
                  ).length;
                  const expandedAgent =
                    expandedTokenAgentId !== null
                      ? group.agents.find((agent) => agent.id === expandedTokenAgentId) ?? null
                      : null;
                  const expandedActiveToken = expandedAgent
                    ? trustPolicy?.agentTokens.find((t) => t.agentId === expandedAgent.id) ?? null
                    : null;
                  const expandedSelectedTier: McpTrustTier = expandedAgent
                    ? agentTierChoices[expandedAgent.id] ?? expandedActiveToken?.tier ?? "read_only"
                    : "read_only";

                  return (
                    <section
                      key={group.key}
                      className="rounded-[var(--desk-radius)] border border-border bg-card/60"
                    >
                      <button
                        type="button"
                        aria-expanded={!isCollapsed}
                        onClick={() => toggleMcpGateway(group.key)}
                        className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left hover:bg-accent/30"
                      >
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          {isCollapsed ? (
                            <ChevronRight
                              size={13}
                              className="shrink-0 text-muted-foreground"
                              aria-hidden="true"
                            />
                          ) : (
                            <ChevronDown
                              size={13}
                              className="shrink-0 text-muted-foreground"
                              aria-hidden="true"
                            />
                          )}
                          <span className="text-xs font-semibold text-foreground">
                            {group.label}
                          </span>
                          {group.hostSubtitle ? (
                            <span className="truncate font-mono text-[10px] text-muted-foreground">
                              {group.hostSubtitle}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span className="rounded-full border border-border bg-background px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                            {group.agents.length}{" "}
                            {group.agents.length === 1 ? "agent" : "agents"}
                          </span>
                          {activeCountInGroup > 0 ? (
                            <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                              {activeCountInGroup}{" "}
                              {activeCountInGroup === 1 ? "token" : "tokens"}
                            </span>
                          ) : null}
                        </div>
                      </button>

                      {!isCollapsed ? (
                        <div className="space-y-2.5 border-t border-border/60 p-3">
                          <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                            {group.agents.map((agent) => {
                              const activeToken =
                                trustPolicy?.agentTokens.find((t) => t.agentId === agent.id) ??
                                null;
                              const isExpanded = expandedTokenAgentId === agent.id;
                              const health = deriveAgentStatus(agent, homelabHosts, homelabProbes);
                              const indicator = agentStatusIndicator(health);

                              return (
                                <li
                                  key={agent.id}
                                  className={`flex flex-col justify-between gap-2 rounded-[var(--desk-radius)] border p-2.5 transition-colors ${
                                    isExpanded
                                      ? "border-primary bg-accent/40"
                                      : "border-border bg-card"
                                  }`}
                                >
                                  <div className="min-w-0 space-y-1.5">
                                    <div className="flex items-center gap-1.5">
                                      <span
                                        className={`inline-block h-2 w-2 shrink-0 rounded-full ${indicator.dotClass}`}
                                        title={indicator.label}
                                        aria-label={indicator.label}
                                      />
                                      <span
                                        className="truncate text-xs font-medium text-foreground"
                                        title={agent.name}
                                      >
                                        {agent.name}
                                      </span>
                                    </div>
                                    <div>
                                      {activeToken ? (
                                        <span className="inline-block max-w-full truncate rounded border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                                          {trustTierLabel(activeToken.tier)}
                                        </span>
                                      ) : (
                                        <span className="inline-block rounded border border-border/70 bg-muted/50 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                          Global token
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex items-center justify-end border-t border-border/50 pt-1.5">
                                    <button
                                      type="button"
                                      aria-expanded={isExpanded}
                                      aria-label={`Token settings for ${agent.name}`}
                                      onClick={() => {
                                        setConfirmRevokeAgentId(null);
                                        setExpandedTokenAgentId((prev) =>
                                          prev === agent.id ? null : agent.id,
                                        );
                                      }}
                                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                                        isExpanded
                                          ? "border-primary bg-primary/15 text-foreground"
                                          : "border-border bg-background text-foreground hover:border-primary hover:bg-accent"
                                      }`}
                                    >
                                      <KeyRound size={10} aria-hidden="true" />
                                      {isExpanded ? "Close" : "Token / Edit"}
                                    </button>
                                  </div>
                                </li>
                              );
                            })}
                          </ul>

                          {expandedAgent ? (
                            <div className="space-y-2.5 rounded-[var(--desk-radius)] border border-primary/40 bg-card p-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0 space-y-0.5">
                                  <div className="text-xs font-semibold text-foreground">
                                    {expandedAgent.name} · Per-Agent MCP Token
                                  </div>
                                  {expandedActiveToken ? (
                                    <div className="font-mono text-[10px] text-muted-foreground">
                                      Issued{" "}
                                      {expandedActiveToken.createdAt
                                        .slice(0, 19)
                                        .replace("T", " ")}{" "}
                                      UTC
                                    </div>
                                  ) : (
                                    <div className="text-[10px] text-muted-foreground">
                                      Currently inherits the global MCP token.
                                    </div>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmRevokeAgentId(null);
                                    setExpandedTokenAgentId(null);
                                  }}
                                  className="text-[11px] text-muted-foreground hover:text-foreground"
                                >
                                  Close
                                </button>
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                <select
                                  aria-label={`Trust tier for ${expandedAgent.name}`}
                                  disabled={trustBusy}
                                  value={expandedSelectedTier}
                                  onChange={(e) => {
                                    const val = e.currentTarget.value;
                                    if (
                                      val === "standard" ||
                                      val === "boards_calendar_write" ||
                                      val === "read_only"
                                    ) {
                                      setAgentTierChoices((prev) => ({
                                        ...prev,
                                        [expandedAgent.id]: val,
                                      }));
                                    }
                                  }}
                                  className="rounded border border-border bg-background px-2 py-1 text-[11px] text-foreground focus-visible:outline-none focus-visible:border-primary"
                                >
                                  {TRUST_TIER_OPTIONS.map((opt) => (
                                    <option key={opt.id} value={opt.id}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  disabled={trustBusy}
                                  onClick={() => void handleGenerateAgentToken(expandedAgent)}
                                  className="inline-flex items-center gap-1 rounded border border-border bg-background px-2.5 py-1 text-[11px] font-medium hover:border-primary hover:bg-accent disabled:opacity-50"
                                >
                                  <KeyRound size={11} aria-hidden="true" />
                                  {expandedActiveToken ? "Rotate Token" : "Generate Token"}
                                </button>
                                {expandedActiveToken ? (
                                  confirmRevokeAgentId === expandedAgent.id ? (
                                    <span className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={trustBusy}
                                        onClick={() => {
                                          setConfirmRevokeAgentId(null);
                                          void handleRevokeAgentToken(expandedAgent);
                                        }}
                                        className="inline-flex items-center gap-1 rounded border border-destructive bg-destructive px-2 py-1 text-[11px] font-medium text-destructive-foreground hover:opacity-90 disabled:opacity-50"
                                      >
                                        Confirm?
                                      </button>
                                      <button
                                        type="button"
                                        disabled={trustBusy}
                                        onClick={() => setConfirmRevokeAgentId(null)}
                                        className="rounded border border-border px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-accent"
                                      >
                                        Cancel
                                      </button>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={trustBusy}
                                      onClick={() => setConfirmRevokeAgentId(expandedAgent.id)}
                                      className="inline-flex items-center gap-1 rounded border border-destructive/40 bg-destructive/10 px-2 py-1 text-[11px] font-medium text-destructive hover:bg-destructive/20 disabled:opacity-50"
                                    >
                                      <Trash2 size={11} aria-hidden="true" />
                                      Revoke
                                    </button>
                                  )
                                ) : null}
                              </div>
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </section>
                  );
                })}
              </div>
            )}
          </div>
            </div>
          ) : null}
        </div>

        {/* ALLOW MCP VAULT READ (READ-ONLY) */}
        <div className="space-y-2.5 rounded border border-border/80 bg-background/40 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <FolderSearch size={13} className="text-primary" aria-hidden="true" />
                Allow MCP Vault Read (Read-Only)
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Lets authenticated MCP agents list, search, and read files inside your mounted
                Lyceum vaults. Writes and deletes stay blocked.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="text-[11px] font-medium text-muted-foreground">
                {trustPolicy?.allowVaultRead ? "Enabled" : "Off"}
              </span>
              <button
                type="button"
                role="switch"
                aria-label="Allow MCP Vault Read (Read-Only)"
                aria-checked={trustPolicy?.allowVaultRead ?? false}
                disabled={vaultReadBusy || trustPolicy === null}
                onClick={() => void handleToggleAllowVaultRead()}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50 ${
                  trustPolicy?.allowVaultRead
                    ? "border-primary bg-primary"
                    : "border-border bg-muted"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-background shadow-xs transition-transform ${
                    trustPolicy?.allowVaultRead ? "translate-x-4" : "translate-x-0.5"
                  }`}
                />
              </button>
            </div>
          </div>
          {vaultReadNote ? (
            <p
              role="status"
              className="rounded border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[11px] text-emerald-700 dark:text-emerald-300"
            >
              {vaultReadNote}
            </p>
          ) : null}
          {vaultReadError ? (
            <p
              role="alert"
              className="rounded border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-[11px] text-destructive"
            >
              {vaultReadError}
            </p>
          ) : null}
        </div>

        {/* EXTERNAL HARNESS TOKENS (#213) */}
        <div className="space-y-3 rounded border border-border/80 bg-background/40 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <KeyRound size={13} className="text-primary" aria-hidden="true" />
                External Harness Tokens
              </div>
              <p className="text-[11px] text-muted-foreground">
                Issue dedicated copy-once bearer tokens for non-Hermes coding tools (Antigravity,
                Claude Code, or local scripts). Defaults to Read-Only; only the SHA-256 digest is
                stored on disk.
              </p>
            </div>
            <span className="rounded-full border border-border bg-card px-2.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              {trustPolicy?.externalTokens.length ?? 0} active
            </span>
          </div>

          <form
            className="flex flex-wrap items-end gap-2.5"
            onSubmit={(event) => {
              event.preventDefault();
              void handleCreateExternalToken();
            }}
          >
            <label className="min-w-[180px] flex-1 space-y-1">
              <span className="block text-[11px] font-medium text-foreground">Label</span>
              <input
                type="text"
                maxLength={64}
                value={externalLabel}
                disabled={externalBusy}
                placeholder="Antigravity, Claude Code, or script"
                onChange={(event) => setExternalLabel(event.currentTarget.value)}
                className="w-full rounded border border-border bg-card px-2.5 py-1.5 text-xs text-foreground focus-visible:outline-none focus-visible:border-primary disabled:opacity-50"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-foreground">Trust Tier</span>
              <select
                aria-label="External token trust tier"
                disabled={externalBusy}
                value={externalTier}
                onChange={(event) => {
                  const val = event.currentTarget.value;
                  if (
                    val === "standard" ||
                    val === "boards_calendar_write" ||
                    val === "read_only"
                  ) {
                    setExternalTier(val);
                  }
                }}
                className="rounded border border-border bg-card px-2.5 py-1.5 text-xs text-foreground focus-visible:outline-none focus-visible:border-primary disabled:opacity-50"
              >
                {TRUST_TIER_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="submit"
              disabled={externalBusy || externalLabel.trim().length === 0}
              className="inline-flex items-center gap-1.5 rounded border border-primary bg-primary/15 px-3 py-1.5 text-xs font-medium text-foreground hover:bg-primary/25 disabled:opacity-50"
            >
              <KeyRound size={12} aria-hidden="true" />
              {externalBusy ? "Creating..." : "Create Token"}
            </button>
          </form>

          {createdExternalToken ? (
            <div
              role="region"
              aria-label="Copy-once external MCP token"
              className="space-y-2 rounded border border-amber-500/50 bg-amber-500/10 p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-foreground">
                    Copy-Once Token for {createdExternalToken.record.label} (
                    {trustTierLabel(createdExternalToken.record.tier)})
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    This plaintext bearer token is shown once and never stored. Only its SHA-256
                    digest is saved on disk. Dismissing this banner clears it permanently.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss external token banner"
                  onClick={() => setCreatedExternalToken(null)}
                  className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 overflow-x-auto rounded border border-border bg-card px-2.5 py-1.5 font-mono text-[11px] text-foreground select-all">
                  {createdExternalToken.token}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyCreatedExternalToken()}
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-primary bg-primary/15 px-2.5 py-1.5 text-[11px] font-medium text-foreground hover:bg-primary/25"
                >
                  {copiedKey === "external-token-once" ? (
                    <Check size={12} aria-hidden="true" />
                  ) : (
                    <Copy size={12} aria-hidden="true" />
                  )}
                  {copiedKey === "external-token-once" ? "Copied (60s)" : "Copy Token"}
                </button>
                <button
                  type="button"
                  onClick={() => setCreatedExternalToken(null)}
                  className="rounded border border-border bg-card px-2.5 py-1.5 text-[11px] font-medium hover:bg-accent"
                >
                  Dismiss
                </button>
              </div>
            </div>
          ) : null}

          {externalNote ? (
            <p
              role="status"
              className="rounded border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[11px] text-emerald-700 dark:text-emerald-300"
            >
              {externalNote}
            </p>
          ) : null}
          {externalError ? (
            <p
              role="alert"
              className="rounded border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-[11px] text-destructive"
            >
              {externalError}
            </p>
          ) : null}

          {(trustPolicy?.externalTokens.length ?? 0) === 0 ? (
            <p className="text-[11px] text-muted-foreground">
              No external harness tokens issued yet.
            </p>
          ) : (
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {(trustPolicy?.externalTokens ?? []).map((rec) => (
                <li
                  key={rec.id}
                  className="flex flex-col justify-between gap-2 rounded-[var(--desk-radius)] border border-border bg-card p-2.5"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="truncate text-xs font-medium text-foreground"
                        title={rec.label}
                      >
                        {rec.label}
                      </span>
                      <span className="shrink-0 rounded border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                        {trustTierLabel(rec.tier)}
                      </span>
                    </div>
                    <div className="font-mono text-[10px] text-muted-foreground">
                      Created {rec.createdAt.slice(0, 19).replace("T", " ")} UTC
                    </div>
                  </div>
                  <div className="flex items-center justify-end border-t border-border/50 pt-1.5">
                    {confirmRevokeExternalId === rec.id ? (
                      <span className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={externalBusy}
                          onClick={() => {
                            setConfirmRevokeExternalId(null);
                            void handleRevokeExternalToken(rec);
                          }}
                          className="inline-flex items-center gap-1 rounded border border-destructive bg-destructive px-2 py-0.5 text-[10px] font-medium text-destructive-foreground hover:opacity-90 disabled:opacity-50"
                        >
                          Confirm?
                        </button>
                        <button
                          type="button"
                          disabled={externalBusy}
                          onClick={() => setConfirmRevokeExternalId(null)}
                          className="rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent"
                        >
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={externalBusy}
                        onClick={() => setConfirmRevokeExternalId(rec.id)}
                        className="inline-flex items-center gap-1 rounded border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-[10px] font-medium text-destructive hover:bg-destructive/20 disabled:opacity-50"
                      >
                        <Trash2 size={10} aria-hidden="true" />
                        Revoke
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* FORGEJO CARD BADGES (#39) */}
        <ForgejoBadgeSection />

        {/* HOMELAB TOKEN & SESSION TELEMETRY */}
        <div className="rounded border border-border/80 bg-background/40">
          <button
            type="button"
            aria-expanded={showTelemetry}
            onClick={() => setShowTelemetry((prev) => !prev)}
            className="flex w-full flex-wrap items-center justify-between gap-2 p-4 text-left hover:bg-accent/30"
          >
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                {showTelemetry ? (
                  <ChevronDown size={13} className="text-muted-foreground" aria-hidden="true" />
                ) : (
                  <ChevronRight size={13} className="text-muted-foreground" aria-hidden="true" />
                )}
                <Activity size={13} className="text-primary" aria-hidden="true" />
                Homelab Token &amp; Session Telemetry
              </div>
              <p className="pl-5 text-[11px] text-muted-foreground">
                Aggregated local SQLite turn counts, token volume, and average response latency per
                registered Hermes agent.
              </p>
            </div>
            <span className="rounded-full border border-border bg-card px-2.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              {telemetryRows.length} {telemetryRows.length === 1 ? "agent" : "agents"}
            </span>
          </button>

          {showTelemetry ? (
            <div className="space-y-3 border-t border-border/60 p-4">
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={telemetryLoading}
                  onClick={() => void loadTrustAndTelemetry()}
                  className="inline-flex items-center gap-1 rounded border border-border bg-card px-2.5 py-1 text-[11px] font-medium hover:border-primary hover:bg-accent disabled:opacity-50"
                >
                  <RefreshCw size={11} aria-hidden="true" />
                  {telemetryLoading ? "Refreshing…" : "Refresh"}
                </button>
              </div>

          {telemetryRows.length === 0 ? (
            <p className="text-[11px] text-muted-foreground">
              No completed assistant turns recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto rounded border border-border bg-card">
              <table className="w-full border-collapse text-left text-[11px]">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-[10px] uppercase tracking-wider text-muted-foreground">
                    <th className="px-3 py-2 font-semibold">Agent</th>
                    <th className="px-3 py-2 font-semibold text-right">Turns</th>
                    <th className="px-3 py-2 font-semibold text-right">Prompt Tok</th>
                    <th className="px-3 py-2 font-semibold text-right">Completion Tok</th>
                    <th className="px-3 py-2 font-semibold text-right">Avg Latency</th>
                  </tr>
                </thead>
                <tbody>
                  {telemetryRows.map((row) => {
                    const agent = registeredAgents.find((a) => a.id === row.agentId);
                    return (
                      <tr key={row.agentId} className="border-b border-border/60 last:border-b-0">
                        <td className="px-3 py-2 font-medium text-foreground">
                          {agent?.name ?? `Agent #${row.agentId}`}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-muted-foreground">
                          {row.turnCount.toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-muted-foreground">
                          {row.totalPromptTokens.toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-muted-foreground">
                          {row.totalCompletionTokens.toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-muted-foreground">
                          {formatTelemetryElapsed(row.avgElapsedMs)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
            </div>
          ) : null}
        </div>

        {/* MCP ACTIVITY & AUDIT LOG */}
        <div className="rounded border border-border/80 bg-background/40">
          <button
            type="button"
            aria-expanded={showAuditLog}
            onClick={() => setShowAuditLog((prev) => !prev)}
            className="flex w-full flex-wrap items-center justify-between gap-2 p-4 text-left hover:bg-accent/30"
          >
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                {showAuditLog ? (
                  <ChevronDown size={13} className="text-muted-foreground" aria-hidden="true" />
                ) : (
                  <ChevronRight size={13} className="text-muted-foreground" aria-hidden="true" />
                )}
                <ScrollText size={13} className="text-primary" aria-hidden="true" />
                MCP Activity &amp; Audit Log
              </div>
              <p className="pl-5 text-[11px] text-muted-foreground">
                Paginated history of Desk MCP mutations, confirmations, and outcomes with redacted
                metadata previews.
              </p>
            </div>
            <span className="rounded-full border border-border bg-card px-2.5 py-0.5 text-[10px] font-medium text-muted-foreground tabular-nums">
              {auditRows.length > 0 ? `${auditRows.length} loaded` : "View log"}
            </span>
          </button>

          {showAuditLog ? (
            <div className="space-y-3 border-t border-border/60 p-4">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div className="flex flex-wrap items-end gap-2">
                  <label className="space-y-1">
                    <span className="block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                      Outcome
                    </span>
                    <select
                      aria-label="Filter MCP audit log by outcome"
                      value={auditOutcome}
                      onChange={(event) => setAuditOutcome(event.currentTarget.value)}
                      className="rounded border border-border bg-card px-2 py-1 text-[11px] text-foreground focus-visible:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/40"
                    >
                      {AUDIT_OUTCOME_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                      Actor
                    </span>
                    <select
                      aria-label="Filter MCP audit log by actor"
                      value={auditActor}
                      onChange={(event) => setAuditActor(event.currentTarget.value)}
                      className="rounded border border-border bg-card px-2 py-1 text-[11px] text-foreground focus-visible:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/40"
                    >
                      <option value="All">All</option>
                      <option value="__shared__">Shared</option>
                      {auditActors.map((actor) => (
                        <option key={actor} value={actor}>
                          {actor}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <button
                  type="button"
                  disabled={auditLoading || auditLoadingMore}
                  onClick={() => void loadAuditLog("reset", auditOutcome, auditActor)}
                  className="inline-flex items-center gap-1 rounded border border-border bg-card px-2.5 py-1 text-[11px] font-medium hover:border-primary hover:bg-accent disabled:opacity-50"
                >
                  <RefreshCw size={11} aria-hidden="true" />
                  {auditLoading ? "Refreshing…" : "Refresh"}
                </button>
              </div>

              {auditError ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-destructive/40 bg-destructive/10 px-3 py-2 text-[11px] text-destructive"
                >
                  <span>{auditError}</span>
                  <button
                    type="button"
                    onClick={() => void loadAuditLog("reset", auditOutcome, auditActor)}
                    className="rounded border border-destructive/40 bg-card px-2 py-0.5 text-[11px] font-medium text-destructive hover:bg-destructive/15"
                  >
                    Retry
                  </button>
                </div>
              ) : null}

              {auditLoading && auditRows.length === 0 ? (
                <p role="status" className="text-[11px] text-muted-foreground">
                  Loading MCP activity…
                </p>
              ) : !auditError && auditRows.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  No MCP activity recorded yet
                </p>
              ) : auditRows.length > 0 ? (
                <>
                  <div className="overflow-x-auto rounded border border-border bg-card">
                    <table className="w-full border-collapse text-left text-[11px]">
                      <thead>
                        <tr className="border-b border-border bg-muted/40 text-[10px] uppercase tracking-wider text-muted-foreground">
                          <th className="px-3 py-2 font-semibold">Time</th>
                          <th className="px-3 py-2 font-semibold">Actor</th>
                          <th className="px-3 py-2 font-semibold">Tool</th>
                          <th className="px-3 py-2 font-semibold">Outcome</th>
                          <th className="px-3 py-2 font-semibold">Details</th>
                        </tr>
                      </thead>
                      <tbody>
                        {auditRows.map((entry) => (
                          <tr
                            key={entry.id}
                            className="border-b border-border/60 align-top last:border-b-0"
                          >
                            <td className="whitespace-nowrap px-3 py-2 font-mono text-[10px] text-muted-foreground tabular-nums">
                              {formatAuditTime(entry.created_at)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 text-foreground">
                              {entry.actor ?? "Shared"}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 font-mono text-[10px] font-medium text-foreground">
                              {entry.tool_name}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2">
                              <span
                                className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-medium ${auditOutcomeBadgeClass(entry.outcome)}`}
                              >
                                {entry.outcome}
                              </span>
                            </td>
                            <td className="max-w-md break-all px-3 py-2 font-mono text-[10px] text-muted-foreground">
                              {entry.args_json}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {auditHasMore ? (
                    <div className="flex justify-center">
                      <button
                        type="button"
                        disabled={auditLoadingMore}
                        onClick={() => {
                          const lastRow = auditRows[auditRows.length - 1];
                          if (lastRow) {
                            void loadAuditLog("older", auditOutcome, auditActor, lastRow.id);
                          }
                        }}
                        className="rounded border border-border bg-card px-3 py-1.5 text-[11px] font-medium text-foreground hover:border-primary hover:bg-accent disabled:opacity-50"
                      >
                        {auditLoadingMore ? "Loading older…" : "Load Older"}
                      </button>
                    </div>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
