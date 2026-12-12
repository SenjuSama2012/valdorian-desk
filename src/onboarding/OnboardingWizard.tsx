import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  KeyRound,
  Server,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { SyncAuthForm } from "@/components/SyncAuthForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  useDesk,
  type AuthStatusDto,
  type OnboardingStateDto,
  type SyncStatusDto,
  type UpdateChannel,
} from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import {
  configureRemoteHermesGateway,
  connectLocalHermesMcpWorkflow,
  issueRemoteMcpQuickConnect,
} from "@/mcpSettings";
import { buildHermesApiKeyPrompt } from "@/settings/accountSecurityModel";
import { copySecretWithAutoClear } from "@/sync/clipboardGuard";
import { SyncRecoveryFlow } from "@/sync/SyncRecoveryFlow";
import { SyncServerDeployCard } from "@/sync/SyncServerDeployCard";
import { usePairingCountdown } from "@/sync/usePairingCountdown";
import {
  nextStepAfterAccount,
  resolveRecoveryKeyBranch,
  type OnboardingStep,
} from "./onboardingModel";

type OnboardingWizardProps = {
  initialAuth: AuthStatusDto;
  initialOnboarding: OnboardingStateDto;
  onCompleted: () => void;
};

export function OnboardingWizard({
  initialAuth,
  initialOnboarding,
  onCompleted,
}: OnboardingWizardProps) {
  const desk = useDesk();
  const navigate = useNavigate();
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  const [step, setStep] = useState<OnboardingStep>(1);
  const [auth, setAuth] = useState<AuthStatusDto>(initialAuth);
  const [syncStatus, setSyncStatus] = useState<SyncStatusDto | null>(null);
  const [showSyncForm, setShowSyncForm] = useState(false);
  const [showDeployHelp, setShowDeployHelp] = useState(false);
  const [showApiKeyInfo, setShowApiKeyInfo] = useState(false);
  const [copiedApiKeyPrompt, setCopiedApiKeyPrompt] = useState(false);

  // Step 3: Hermes & MCP setup
  const [hermesMode, setHermesMode] = useState<"local" | "remote" | "skip">(
    initialOnboarding.local_hermes_detected ? "local" : "remote",
  );
  const [remoteLabel, setRemoteLabel] = useState("Homelab Gateway");
  const [remoteUrl, setRemoteUrl] = useState("");
  const [remoteApiKey, setRemoteApiKey] = useState("");
  const [hermesConnected, setHermesConnected] = useState(false);
  const [hermesMessage, setHermesMessage] = useState<string | null>(null);

  // Remote MCP Quick Connect (explicit bind-IP confirmation; never silent or 127.0.0.1)
  const [detectedIps, setDetectedIps] = useState<string[]>([]);
  const [selectedBindIp, setSelectedBindIp] = useState("");
  const [mcpPort, setMcpPort] = useState(14210);
  const [bindConfirmed, setBindConfirmed] = useState(false);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [pairingPrompt, setPairingPrompt] = useState<string | null>(null);
  const [copiedPairingPrompt, setCopiedPairingPrompt] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const { secondsLeft: pairingSecondsLeft, start: startPairingCountdown } = usePairingCountdown(
    () => {
      setPairingCode(null);
      setPairingPrompt(null);
    },
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedChannel, setSelectedChannel] = useState<UpdateChannel>("stable");

  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  const refreshSyncStatus = useCallback(async () => {
    try {
      const next = await desk.syncGetStatus();
      setSyncStatus(next);
    } catch {
      setSyncStatus(null);
    }
  }, [desk]);

  function goToStep(next: OnboardingStep) {
    setError(null);
    setCopyError(null);
    setStep(next);
  }

  async function handleAccountAuthenticated(nextAuth: AuthStatusDto) {
    setAuth(nextAuth);
    setShowSyncForm(false);
    await refreshSyncStatus();
    goToStep(nextStepAfterAccount(nextAuth.signed_in));
  }

  async function handleConnectLocalHermes() {
    setBusy(true);
    setError(null);
    try {
      const settings = await desk.deskSettings().catch(() => ({ mcp_port: 14210, netbird_bind_ip: null }));
      const res = await connectLocalHermesMcpWorkflow({
        desk,
        port: settings.mcp_port || 14210,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setHermesConnected(true);
      setHermesMessage(res.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleConnectRemoteHermes(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await configureRemoteHermesGateway({
        desk,
        storage: window.localStorage,
        label: remoteLabel,
        rawUrl: remoteUrl,
        apiKey: remoteApiKey,
        agentMode: "add-default",
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setRemoteApiKey("");
      setHermesConnected(true);

      const settings = await desk
        .deskSettings()
        .catch(() => ({ mcp_port: 14210, netbird_bind_ip: null }));
      setMcpPort(settings.mcp_port || 14210);
      const ips = await desk.detectMeshBindIps().catch(() => [] as string[]);
      setDetectedIps(ips);
      const initialIp = settings.netbird_bind_ip?.trim() || ips[0] || "";
      setSelectedBindIp(initialIp);
      setBindConfirmed(false);

      if (ips.length === 0 && !settings.netbird_bind_ip) {
        setHermesMessage(
          "Remote Hermes gateway verified and saved! No mesh VPN IP (Tailscale/NetBird) was detected on this machine yet — you can finish setup now and configure Desk MCP later in Settings → Desk MCP.",
        );
      } else {
        setHermesMessage(
          "Remote Hermes gateway verified and saved! Confirm your bind IP below to issue a 5-minute Quick Connect pairing code for Desk MCP.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleIssueQuickConnect() {
    setBusy(true);
    setError(null);
    try {
      const res = await issueRemoteMcpQuickConnect({
        desk,
        bindIp: selectedBindIp,
        port: mcpPort,
        confirmed: bindConfirmed,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setPairingCode(res.formattedCode);
      setPairingPrompt(res.prompt);
      startPairingCountdown(Math.max(1, Math.ceil((res.expiresAtMs - Date.now()) / 1000)));
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyPairingPrompt() {
    if (!pairingPrompt) return;
    setCopyError(null);
    const res = await copySecretWithAutoClear(pairingPrompt, 60_000);
    if (!res.ok) {
      setCopyError(res.error ?? "Could not copy pairing prompt.");
      return;
    }
    setCopiedPairingPrompt(true);
    window.setTimeout(() => setCopiedPairingPrompt(false), 2500);
  }

  async function handleCopyApiKeyPrompt() {
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(buildHermesApiKeyPrompt());
      setCopiedApiKeyPrompt(true);
      window.setTimeout(() => setCopiedApiKeyPrompt(false), 2500);
    } catch {
      setCopyError("Could not copy prompt to clipboard.");
    }
  }

  async function handleFinish() {
    setBusy(true);
    setError(null);
    try {
      await desk.setUpdateChannel(selectedChannel).catch(() => undefined);
      await desk.onboardingComplete();
      onCompleted();
      navigate("/");
    } catch (err: unknown) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  const keyBranch = resolveRecoveryKeyBranch({
    hasActiveCeremony: false,
    syncStatus,
  });

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-10 text-foreground">
      <div className="w-full max-w-2xl space-y-6">
        <header className="space-y-2 text-center">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Valdorian Desk Setup · Step {step} of 4
          </p>
          <div className="flex justify-center gap-2">
            {([1, 2, 3, 4] as const).map((s) => (
              <span
                key={s}
                className={`h-1.5 w-14 rounded-full ${s <= step ? "bg-primary" : "bg-muted"}`}
              />
            ))}
          </div>
        </header>

        <main className="space-y-5 rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
          {error ? (
            <div
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {error}
            </div>
          ) : null}

          {/* STEP 1: Account & Sync Mode */}
          {step === 1 ? (
            <div className="space-y-5">
              <div className="space-y-2 text-center">
                <div className="flex items-center justify-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-foreground" aria-hidden="true" />
                  <h1 ref={headingRef} tabIndex={-1} className="text-xl font-semibold outline-none">
                    Welcome to Valdorian Desk
                  </h1>
                </div>
                <p className="mx-auto max-w-lg text-sm text-muted-foreground">
                  Valdorian Desk works 100% offline with zero account. Start local-only right now,
                  or connect a self-hosted Sync Server for end-to-end encrypted multi-device sync.
                </p>
              </div>

              {auth.signed_in ? (
                <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-4 text-center">
                  <p className="text-sm text-foreground">
                    Currently signed in as <strong>{auth.username}</strong> ({auth.server_url}).
                  </p>
                  <Button
                    onClick={() => {
                      void refreshSyncStatus().then(() => goToStep(2));
                    }}
                  >
                    Continue
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap justify-center gap-3">
                    <Button size="lg" onClick={() => goToStep(3)}>
                      Start Local Only (Offline)
                    </Button>
                    <Button
                      size="lg"
                      variant={showSyncForm ? "secondary" : "outline"}
                      onClick={() => setShowSyncForm((open) => !open)}
                    >
                      Connect Sync Account
                    </Button>
                  </div>

                  {showSyncForm ? (
                    <div className="space-y-4 rounded-xl border border-border bg-muted/20 p-4">
                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={() => setShowDeployHelp((v) => !v)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                        >
                          {showDeployHelp ? (
                            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          How to run a Sync Server
                        </button>
                        {showDeployHelp ? <SyncServerDeployCard /> : null}
                      </div>

                      <div className="border-t border-border pt-4">
                        <SyncAuthForm onAuthenticated={(a) => void handleAccountAuthenticated(a)} />
                      </div>
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          ) : null}

          {/* STEP 2: Shared Sync Recovery Key Ceremony */}
          {step === 2 ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-primary" aria-hidden="true" />
                <h1 ref={headingRef} tabIndex={-1} className="text-lg font-semibold outline-none">
                  End-to-End Sync Recovery Key
                </h1>
              </div>

              {keyBranch === "already_loaded" ? (
                <div className="space-y-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-4 text-xs">
                  <p className="font-medium text-foreground">
                    Your Sync Recovery Key is already loaded on this device.
                  </p>
                  <Button size="sm" onClick={() => goToStep(3)}>
                    Continue to Hermes Setup
                  </Button>
                </div>
              ) : keyBranch === "generate" || keyBranch === "import" ? (
                <SyncRecoveryFlow
                  mode={keyBranch}
                  presentation="inline"
                  onComplete={(nextStatus) => {
                    if (nextStatus) {
                      setSyncStatus(nextStatus);
                    }
                    goToStep(3);
                  }}
                  onCancel={() => goToStep(3)}
                />
              ) : (
                <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-4 text-xs">
                  <p className="text-muted-foreground">
                    Could not reach the Sync Server to check your Recovery Key status right now.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => void refreshSyncStatus()}>
                      Retry
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => goToStep(3)}>
                      Skip for now
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ) : null}

          {/* STEP 3: Hermes & Desk MCP Setup */}
          {step === 3 ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <Server className="h-5 w-5 text-primary" aria-hidden="true" />
                <h1 ref={headingRef} tabIndex={-1} className="text-lg font-semibold outline-none">
                  Connect Hermes (Optional)
                </h1>
              </div>
              <p className="text-xs text-muted-foreground">
                Connect a local or remote Hermes gateway so your agents can work inside the Agent
                Drawer and Conclave.
              </p>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={hermesMode === "local" ? "default" : "outline"}
                  onClick={() => setHermesMode("local")}
                >
                  This Computer (Local)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={hermesMode === "remote" ? "default" : "outline"}
                  onClick={() => setHermesMode("remote")}
                >
                  Remote Machine / Homelab
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={hermesMode === "skip" ? "default" : "outline"}
                  onClick={() => setHermesMode("skip")}
                >
                  Skip for Now
                </Button>
              </div>

              {hermesMode === "local" ? (
                <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-4 text-xs">
                  <p className="text-muted-foreground">
                    One-click local wiring configures <code className="font-mono">~/.hermes/config.yaml</code>{" "}
                    to talk to Valdorian Desk MCP on loopback (<code className="font-mono">127.0.0.1</code>).
                  </p>
                  <Button
                    size="sm"
                    onClick={() => void handleConnectLocalHermes()}
                    disabled={busy}
                  >
                    {busy ? "Connecting…" : "Auto-Connect Local Hermes"}
                  </Button>
                </div>
              ) : hermesMode === "remote" ? (
                <div className="space-y-4 rounded-lg border border-border bg-muted/20 p-4 text-xs">
                  <form onSubmit={handleConnectRemoteHermes} className="space-y-3">
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input
                        value={remoteLabel}
                        onChange={(e) => setRemoteLabel(e.target.value)}
                        placeholder="Gateway label (e.g. Homelab)"
                        required
                      />
                      <Input
                        value={remoteUrl}
                        onChange={(e) => setRemoteUrl(e.target.value)}
                        placeholder="http://<host>:8642"
                        required
                      />
                    </div>
                    <Input
                      type="password"
                      value={remoteApiKey}
                      onChange={(e) => setRemoteApiKey(e.target.value)}
                      placeholder="Hermes API_SERVER_KEY"
                      autoComplete="off"
                      required
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setShowApiKeyInfo((v) => !v)}
                        className="text-xs text-primary hover:underline"
                      >
                        Where do I find API_SERVER_KEY?
                      </button>
                      <Button type="submit" size="sm" disabled={busy}>
                        {busy ? "Probing Gateway…" : "Verify & Save Gateway"}
                      </Button>
                    </div>
                  </form>

                  {showApiKeyInfo ? (
                    <div className="space-y-2 rounded border border-border bg-background p-3">
                      <p className="text-muted-foreground">
                        Ask your Hermes agent directly using this safe prompt (it will never print
                        the key in chat):
                      </p>
                      <pre className="overflow-x-auto whitespace-pre-wrap rounded bg-muted/40 p-2 font-mono text-[11px]">
                        {buildHermesApiKeyPrompt()}
                      </pre>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void handleCopyApiKeyPrompt()}
                      >
                        {copiedApiKeyPrompt ? "Copied Prompt" : "Copy Safe Prompt"}
                      </Button>
                    </div>
                  ) : null}

                  {hermesConnected && (detectedIps.length > 0 || selectedBindIp) ? (
                    <div className="space-y-2.5 border-t border-border pt-3">
                      <p className="font-medium text-foreground">
                        Optional: Pair Desk MCP via 5-Minute Quick Connect
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {detectedIps.map((ip) => (
                          <Button
                            key={ip}
                            type="button"
                            size="sm"
                            variant={selectedBindIp === ip ? "default" : "outline"}
                            onClick={() => setSelectedBindIp(ip)}
                          >
                            {ip}
                          </Button>
                        ))}
                      </div>
                      <label className="flex items-center gap-2 text-xs text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={bindConfirmed}
                          onChange={(e) => setBindConfirmed(e.target.checked)}
                        />
                        <span>
                          Expose Desk MCP on{" "}
                          <code className="font-mono text-foreground">
                            {selectedBindIp || "(select mesh IP)"}:{mcpPort}
                          </code>{" "}
                          for remote pairing
                        </span>
                      </label>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy || !bindConfirmed || !selectedBindIp}
                        onClick={() => void handleIssueQuickConnect()}
                      >
                        Generate 5-Min Quick Connect Code
                      </Button>

                      {pairingCode && pairingPrompt ? (
                        <div className="space-y-2 rounded border border-primary/30 bg-primary/5 p-3">
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-sm font-semibold text-foreground">
                              Code: {pairingCode}
                            </span>
                            <span className="text-[11px] text-muted-foreground">
                              Expires in {pairingSecondsLeft}s
                            </span>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => void handleCopyPairingPrompt()}
                          >
                            {copiedPairingPrompt ? (
                              <>
                                <Check className="mr-1.5 h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                                Copied (60s auto-clear)
                              </>
                            ) : (
                              <>
                                <Copy className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                                Copy Quick Connect Prompt
                              </>
                            )}
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {hermesMessage ? (
                <p
                  role="status"
                  className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-foreground"
                >
                  {hermesMessage}
                </p>
              ) : null}
              {copyError ? (
                <p role="alert" className="text-xs text-destructive">
                  {copyError}
                </p>
              ) : null}

              <div className="flex items-center justify-between pt-2">
                <Button type="button" size="sm" variant="ghost" onClick={() => goToStep(1)}>
                  Back
                </Button>
                <Button type="button" size="sm" onClick={() => goToStep(4)}>
                  {hermesConnected ? "Continue" : "Skip & Continue"}
                </Button>
              </div>
            </div>
          ) : null}

          {/* STEP 4: Ready */}
          {step === 4 ? (
            <div className="space-y-5 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500">
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h1 ref={headingRef} tabIndex={-1} className="text-xl font-semibold outline-none">
                  Valdorian Desk Is Ready
                </h1>
                <p className="mx-auto max-w-md text-sm text-muted-foreground">
                  You can adjust Sync, Local App Lock, Hermes gateways, or Desk MCP anytime under{" "}
                  <strong>Settings</strong>.
                </p>
              </div>
              <div className="mx-auto max-w-md space-y-2 rounded-xl border border-border bg-muted/20 p-3.5 text-left">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-foreground">Release Channel</span>
                  <span className="text-[11px] text-muted-foreground">Optional · changeable anytime</span>
                </div>
                <div
                  role="radiogroup"
                  aria-label="Release channel"
                  className="grid grid-cols-2 gap-2"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selectedChannel === "stable"}
                    disabled={busy}
                    onClick={() => setSelectedChannel("stable")}
                    className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                      selectedChannel === "stable"
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border bg-background/60 text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                    }`}
                  >
                    <div className="font-medium text-foreground">Stable</div>
                    <div className="text-[11px] text-muted-foreground">Recommended releases</div>
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selectedChannel === "nightly"}
                    disabled={busy}
                    onClick={() => setSelectedChannel("nightly")}
                    className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                      selectedChannel === "nightly"
                        ? "border-amber-500/60 bg-amber-500/10 text-foreground"
                        : "border-border bg-background/60 text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                    }`}
                  >
                    <div className="font-medium text-foreground">Nightly</div>
                    <div className="text-[11px] text-muted-foreground">Daily early builds</div>
                  </button>
                </div>
              </div>
              <div className="flex justify-center gap-3">
                <Button type="button" variant="ghost" onClick={() => goToStep(3)} disabled={busy}>
                  Back
                </Button>
                <Button size="lg" onClick={() => void handleFinish()} disabled={busy}>
                  <Sparkles className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  {busy ? "Opening Desk…" : "Open Valdorian Desk"}
                </Button>
              </div>
            </div>
          ) : null}
        </main>
      </div>
    </div>
  );
}
