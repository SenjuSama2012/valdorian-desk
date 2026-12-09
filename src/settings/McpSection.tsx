import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Cpu,
  KeyRound,
  MessageSquare,
  Plug,
  Radar,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useOpenAgentDrawer } from "../conclave/deskScope";
import { desk, errorMessage } from "../desk";
import { readPendingListenerError } from "../mcpListenerError";
import { mcpSettingsFailure, saveMcpSettings } from "../mcpSettings";

type SetupTarget = "local" | "remote";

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

function buildQuickConnectPrompt(mcpUrl: string, code: string): string {
  const pairUrl = `${mcpUrl}/pair`;
  return [
    "Quick-Connect yourself to my remote Valdorian Desk MCP server over our private mesh (no terminal needed on my side):",
    `1. Claim the bearer token directly over our private mesh by calling POST ${pairUrl} with header Content-Type: application/json and JSON body {"code":"${code}"} (single-use, expires in 5 minutes — do NOT print or echo the returned token in chat).`,
    "2. Save the returned `token` value into `VALDORIAN_DESK_MCP_TOKEN` inside `~/.hermes/.env` (chmod 600, replacing any existing `VALDORIAN_DESK_MCP_TOKEN` line).",
    `3. Ensure \`mcp_servers.valdorian-desk\` in ~/.hermes/config.yaml points at ${mcpUrl} with header \`Authorization: "Bearer \${VALDORIAN_DESK_MCP_TOKEN}"\`.`,
    "4. Reload MCP and list my Valdorian Desk boards to confirm all Desk MCP tools are live.",
  ].join("\n");
}

function formatPairingCode(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)}-${code.slice(3)}` : code;
}

export function McpSection() {
  const openAgentDrawer = useOpenAgentDrawer();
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
  const [pairingSecondsLeft, setPairingSecondsLeft] = useState(0);
  const [pairingBusy, setPairingBusy] = useState(false);

  useEffect(() => {
    if (pairingSecondsLeft <= 0) {
      if (pairingCode !== null) {
        setPairingCode(null);
      }
      return;
    }
    const timer = window.setInterval(() => {
      setPairingSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [pairingSecondsLeft, pairingCode]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      desk.deskSettings(),
      readPendingListenerError(),
      desk.detectMeshBindIps().catch(() => [] as string[]),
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
      const err = await readPendingListenerError();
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
      const msg = await desk.connectLocalHermesMcp(Number.isFinite(parsedPort) ? parsedPort : 14210);
      setConnectNote(msg);
    } catch (err: unknown) {
      setConnectError(errorMessage(err));
    } finally {
      setConnectingLocal(false);
    }
  }

  async function copyMcpTokenOnce() {
    setConnectNote(null);
    setConnectError(null);
    try {
      const token = await desk.readMcpTokenForCopy();
      await navigator.clipboard.writeText(token);
      setCopiedKey("token");
      setConnectNote(
        "Bearer token copied to clipboard. Paste it into VALDORIAN_DESK_MCP_TOKEN on your remote host's ~/.hermes/.env (never paste it into chat).",
      );
      window.setTimeout(() => {
        setCopiedKey((current) => (current === "token" ? null : current));
      }, 2200);
    } catch (err: unknown) {
      setConnectError(errorMessage(err));
    }
  }

  async function quickConnectRemoteAgent() {
    if (!remoteUrl) {
      setConnectError(
        "Save this computer's Mesh VPN IP in Step 1 first so your remote agent knows where to pair.",
      );
      return;
    }
    setPairingBusy(true);
    setConnectNote(null);
    setConnectError(null);
    try {
      const issued = await desk.createMcpPairingCode();
      setPairingCode(issued.code);
      setPairingSecondsLeft(issued.expires_in_secs);
      setConnectNote(
        `Quick Connect code ${formatPairingCode(issued.code)} active for ${issued.expires_in_secs}s (single-use). Send the pre-filled prompt in the Agent Drawer to pair.`,
      );
      openAgentDrawer(buildQuickConnectPrompt(remoteUrl, issued.code));
    } catch (err: unknown) {
      setConnectError(errorMessage(err));
    } finally {
      setPairingBusy(false);
    }
  }

  function testMcpInAgentDrawer() {
    openAgentDrawer(
      "Use the `valdorian-desk` MCP server to list my Valdorian Desk boards and tell me how many boards you see.",
    );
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
              that lets your agents read and update Valdorian Desk (<strong>72 tools</strong> across
              Boards, Calendar, Focus, Writer, Library, and Conclave — with an in-app approval
              dialog before any delete).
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
                  className="w-full rounded border border-border bg-card px-2.5 py-1.5 font-mono text-xs outline-none focus:border-primary"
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
                  className="w-full rounded border border-border bg-card px-2.5 py-1.5 font-mono text-xs outline-none focus:border-primary"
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
              boards, all 72 Desk MCP tools are live.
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
      </div>
    </section>
  );
}
