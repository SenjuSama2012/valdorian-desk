import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { BookOpen, Check, CheckCircle2, Copy, Info, KeyRound, Server, ShieldCheck, Sparkles } from "lucide-react";
import { SyncAuthForm } from "../components/SyncAuthForm";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import {
  buildAgentEndpoint,
  normalizeHostBase,
  readHomelabHosts,
  writeHomelabHosts,
} from "../conclave/homelabModel";
import { useDesk } from "../desk";
import type { AuthStatusDto, OnboardingStateDto, RecoveryKeyDto, SyncStatusDto } from "../desk/types";
import { sanitizeDiagnosticsText } from "../diagnosticsFormat";
import { buildQuickConnectPrompt, formatPairingCode, saveMcpSettings } from "../mcpSettings";
import { buildHermesApiKeyPrompt, buildSyncServerDockerSnippet } from "../settings/accountSecurityModel";
import { SyncServerGuideModal } from "../settings/SyncServerGuideModal";
import {
  type OnboardingStep,
  matchesSpotCheckGroup,
  nextStepAfterAccount,
  pickSpotCheckGroupIndex,
  resolveRecoveryKeyBranch,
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
  const [guideModalOpen, setGuideModalOpen] = useState(false);
  const [copiedDeploy, setCopiedDeploy] = useState(false);
  const [showApiKeyInfo, setShowApiKeyInfo] = useState(false);
  const [copiedApiKeyPrompt, setCopiedApiKeyPrompt] = useState(false);

  // Step 2: Recovery Key ceremony
  const [recoveryKey, setRecoveryKey] = useState<RecoveryKeyDto | null>(null);
  const [spotGroupIndex, setSpotGroupIndex] = useState<number>(() => pickSpotCheckGroupIndex());
  const [spotInput, setSpotInput] = useState("");
  const [importKeyInput, setImportKeyInput] = useState("");
  const [copyNotice, setCopyNotice] = useState<string | null>(null);

  // Step 3: Optional Hermes & Desk MCP
  const [hermesTab, setHermesTab] = useState<"local" | "remote">(
    initialOnboarding.local_hermes_detected ? "local" : "remote",
  );
  const [hermesConnected, setHermesConnected] = useState(false);
  const [hermesMessage, setHermesMessage] = useState<string | null>(null);
  const [remoteLabel, setRemoteLabel] = useState("Hermes Gateway");
  const [remoteUrl, setRemoteUrl] = useState("");
  const [remoteApiKey, setRemoteApiKey] = useState("");
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [pairingPrompt, setPairingPrompt] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Move focus to active step heading on step change (DOM side-effect only)
  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  function goToStep(next: OnboardingStep) {
    setError(null);
    if (next !== 2) {
      setRecoveryKey(null);
      setSpotInput("");
      setImportKeyInput("");
    }
    if (next !== 3) {
      setRemoteApiKey("");
      setPairingCode(null);
      setPairingPrompt(null);
    }
    setStep(next);
  }

  async function refreshSyncStatus() {
    try {
      const st = await desk.syncGetStatus();
      setSyncStatus(st);
    } catch {
      setSyncStatus(null);
    }
  }

  async function handleSignedIn(nextAuth: AuthStatusDto) {
    setAuth(nextAuth);
    await refreshSyncStatus();
    goToStep(nextStepAfterAccount(nextAuth.signed_in));
  }

  async function handleGenerateKey() {
    setBusy(true);
    setError(null);
    try {
      const dto = await desk.syncGenerateRecoveryKey();
      setRecoveryKey(dto);
      setSpotGroupIndex(pickSpotCheckGroupIndex());
      setSpotInput("");
      await refreshSyncStatus();
    } catch (err) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function handleImportKey(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const st = await desk.syncImportRecoveryKey(importKeyInput);
      setSyncStatus(st);
      setImportKeyInput("");
      goToStep(3);
    } catch (err) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  function handleCopyRecoveryKey() {
    if (!recoveryKey) return;
    void navigator.clipboard.writeText(recoveryKey.formatted_key);
    setCopyNotice("Copied to clipboard (auto-clears in 60s; check clipboard manager history).");
    window.setTimeout(() => {
      void navigator.clipboard.writeText("").catch(() => {});
    }, 60_000);
  }

  async function handleConnectLocalHermes() {
    setBusy(true);
    setError(null);
    try {
      const settings = await desk.deskSettings();
      const msg = await desk.connectLocalHermesMcp(settings.mcp_port || 14210);
      setHermesConnected(true);
      setHermesMessage(msg);
    } catch (err) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function handleConnectRemoteHermes(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const normalized = normalizeHostBase(remoteUrl);
      if (!normalized) {
        setError("Enter a valid Hermes Gateway URL (e.g. http://host:8642).");
        return;
      }
      const envPath = await desk.saveGatewayApiKey(remoteLabel.trim() || "Homelab Gateway", remoteApiKey);
      const probe = await desk.probeHermesGateway(normalized, envPath);
      const existing = readHomelabHosts(window.localStorage);
      const nextHost = {
        id: `host-${Date.now()}`,
        label: remoteLabel.trim() || "Homelab Gateway",
        hostUrl: normalized,
        envPath,
      };
      const merged = [
        ...existing.filter((h) => normalizeHostBase(h.hostUrl) !== normalized),
        nextHost,
      ];
      writeHomelabHosts(window.localStorage, merged);

      const endpoint = buildAgentEndpoint(normalized, "");
      const modelId = probe.models[0] ?? "hermes-agent";
      await desk.addAgent(
        remoteLabel.trim() || "Hermes",
        "Hermes Agent",
        endpoint,
        modelId,
        "",
        envPath,
        null,
      );
      setRemoteApiKey("");

      // Detect mesh IP & generate 5-Min Quick Connect pairing code
      const settings = await desk.deskSettings();
      const port = settings.mcp_port || 14210;
      let bindIp = settings.netbird_bind_ip ?? "";
      if (!bindIp) {
        const ips = await desk.detectMeshBindIps().catch(() => []);
        if (ips[0]) {
          bindIp = ips[0];
          await saveMcpSettings(desk, String(port), bindIp);
        }
      }
      const paired = await desk.createMcpPairingCode();
      const mcpUrl = bindIp ? `http://${bindIp}:${port}/mcp` : `http://127.0.0.1:${port}/mcp`;
      setPairingCode(formatPairingCode(paired.code));
      setPairingPrompt(buildQuickConnectPrompt(mcpUrl, paired.code));
      setHermesConnected(true);
      setHermesMessage("Remote gateway saved! Send the Quick Connect prompt below to finish MCP pairing.");
    } catch (err) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function handleFinish() {
    setBusy(true);
    setError(null);
    try {
      await desk.onboardingComplete();
      onCompleted();
      navigate("/");
    } catch (err) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  const keyBranch = resolveRecoveryKeyBranch({
    hasActiveCeremony: recoveryKey !== null,
    syncStatus,
  });
  const spotMatched =
    recoveryKey !== null &&
    matchesSpotCheckGroup(recoveryKey.formatted_key, spotGroupIndex, spotInput);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-10 text-foreground">
      <div className="w-full max-w-2xl space-y-6">
        {/* Progress Header */}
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
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {error}
            </div>
          )}

          {/* STEP 1: Account & Sync Mode */}
          {step === 1 && (
            <div className="space-y-5">
              <div className="space-y-2 text-center">
                <div className="flex items-center justify-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-foreground" aria-hidden="true" />
                  <h1 ref={headingRef} tabIndex={-1} className="text-xl font-semibold outline-none">
                    Welcome to Valdorian Desk
                  </h1>
                </div>
                <p className="mx-auto max-w-lg text-sm text-muted-foreground">
                  Valdorian Desk works 100% offline with zero account. Start local-only right now, or connect a self-hosted Sync Server for end-to-end encrypted multi-device sync.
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
                      Connect a Sync Server
                    </Button>
                  </div>

                  <div className="flex justify-center">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setShowDeployHelp((open) => !open)}
                    >
                      <Server className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      {showDeployHelp ? "Hide Sync Server Guide" : "What is a Sync Server?"}
                    </Button>
                  </div>

                  {showDeployHelp && (
                    <div className="space-y-2.5 rounded-lg border border-border bg-muted/40 p-4 text-xs text-muted-foreground">
                      <p>
                        A <strong className="text-foreground">Sync Server</strong> (<code>valdorian-sync</code>) is a lightweight companion service you host on your own computer, home server, or cloud VPS so your desktop and laptop can sync encrypted data. You can skip this now and set it up anytime in Settings → Account &amp; Security.
                      </p>
                      <ol className="list-decimal space-y-1 pl-4 text-[11px]">
                        <li>Open a terminal on the computer or server where you want to host sync.</li>
                        <li>Copy and run the commands below to start <code>valdorian-sync</code>.</li>
                        <li>Click <strong className="text-foreground">Connect a Sync Server</strong> above and paste that server&apos;s URL.</li>
                      </ol>
                      <pre className="overflow-x-auto rounded border border-border bg-background p-2 font-mono text-[11px] text-foreground">
                        {buildSyncServerDockerSnippet()}
                      </pre>
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            void navigator.clipboard
                              .writeText(buildSyncServerDockerSnippet())
                              .then(() => {
                                setCopiedDeploy(true);
                                window.setTimeout(() => setCopiedDeploy(false), 2000);
                              })
                              .catch(() => undefined);
                          }}
                        >
                          {copiedDeploy ? (
                            <>
                              <Check className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                              Copy Deploy Commands
                            </>
                          )}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="border-sky-500/40 bg-sky-500/15 font-medium text-sky-700 hover:bg-sky-500/25 hover:text-sky-800 dark:text-sky-300 dark:hover:text-sky-200"
                          onClick={() => setGuideModalOpen(true)}
                        >
                          <BookOpen className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                          Advanced Setup Guide
                        </Button>
                      </div>
                    </div>
                  )}

                  {showSyncForm && (
                    <div className="space-y-3 border-t border-border pt-4">
                      <SyncAuthForm onAuthenticated={(a) => void handleSignedIn(a)} />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* STEP 2: Sync Recovery Key Ceremony */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-foreground" aria-hidden="true" />
                <h1 ref={headingRef} tabIndex={-1} className="text-xl font-semibold outline-none">
                  Zero-Knowledge Sync Recovery Key
                </h1>
              </div>

              {keyBranch === "already_loaded" && (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    Your E2EE Sync Recovery Key is already loaded on this device.
                  </p>
                  <div className="flex gap-2">
                    <Button variant="ghost" onClick={() => goToStep(1)}>
                      Back
                    </Button>
                    <Button onClick={() => goToStep(3)}>Continue</Button>
                  </div>
                </div>
              )}

              {keyBranch === "generate" && (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    Generate a 256-bit Sync Recovery Key to encrypt your workspace end-to-end before anything leaves this computer.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={() => void handleGenerateKey()} disabled={busy}>
                      {busy ? "Generating…" : "Generate Sync Recovery Key"}
                    </Button>
                    <Button variant="ghost" onClick={() => goToStep(3)}>
                      Skip for now
                    </Button>
                  </div>
                </div>
              )}

              {keyBranch === "active_ceremony" && recoveryKey && (
                <div className="space-y-4">
                  <p className="text-xs text-muted-foreground">
                    Save or print this key now — the Sync Server never sees it and cannot reset it.
                  </p>
                  <div className="flex justify-center rounded-lg bg-white p-3">
                    <img
                      src={`data:image/png;base64,${recoveryKey.qr_png_base64}`}
                      alt="Sync Recovery Key QR Code"
                      className="h-44 w-44"
                    />
                  </div>
                  <div className="rounded-lg border border-border bg-muted/40 p-3 font-mono text-xs break-all">
                    {recoveryKey.formatted_key}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={handleCopyRecoveryKey}>
                      Copy Key
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => window.print()}>
                      Print Recovery Card
                    </Button>
                  </div>
                  {copyNotice && <p className="text-xs text-muted-foreground">{copyNotice}</p>}

                  <div className="space-y-1.5 border-t border-border pt-3">
                    <label className="text-xs font-medium text-foreground" htmlFor="spot-check-input">
                      Spot-Check: Type group #{spotGroupIndex} (5 characters) to confirm you saved it:
                    </label>
                    <Input
                      id="spot-check-input"
                      value={spotInput}
                      onChange={(e) => setSpotInput(e.target.value)}
                      placeholder="XXXXX"
                      autoComplete="off"
                      spellCheck={false}
                      autoCapitalize="characters"
                    />
                  </div>
                  <div className="flex justify-end">
                    <Button disabled={!spotMatched} onClick={() => goToStep(3)}>
                      Continue
                    </Button>
                  </div>
                </div>
              )}

              {keyBranch === "import" && (
                <form onSubmit={handleImportKey} className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    This Sync Account already has an encrypted workspace. Enter your{" "}
                    <code>VALD-XXXXX-...</code> Sync Recovery Key to unlock it on this device.
                  </p>
                  <Input
                    value={importKeyInput}
                    onChange={(e) => setImportKeyInput(e.target.value)}
                    placeholder="VALD-XXXXX-XXXXX-..."
                    autoComplete="off"
                    spellCheck={false}
                    required
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" disabled={busy}>
                      {busy ? "Verifying…" : "Verify & Sync"}
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => goToStep(3)}>
                      Skip for now
                    </Button>
                  </div>
                </form>
              )}

              {keyBranch === "offline_error" && (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    Could not reach the Sync Server to check encryption status. Retry or skip for now and finish later in Settings.
                  </p>
                  <div className="flex gap-2">
                    <Button variant="outline" onClick={() => void refreshSyncStatus()}>
                      Retry
                    </Button>
                    <Button variant="ghost" onClick={() => goToStep(3)}>
                      Skip for now
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 3: Optional Hermes AI & Desk MCP */}
          {step === 3 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-foreground" aria-hidden="true" />
                  <h1 ref={headingRef} tabIndex={-1} className="text-xl font-semibold outline-none">
                    Connect Hermes AI (Optional)
                  </h1>
                </div>
                <Button variant="outline" size="sm" onClick={() => goToStep(4)}>
                  Skip — Use Standalone
                </Button>
              </div>

              <div className="flex justify-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={hermesTab === "local" ? "default" : "outline"}
                  onClick={() => setHermesTab("local")}
                >
                  This Computer {initialOnboarding.local_hermes_detected ? "(Detected)" : ""}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={hermesTab === "remote" ? "default" : "outline"}
                  onClick={() => setHermesTab("remote")}
                >
                  Remote Gateway (Server / VPS)
                </Button>
              </div>

              {hermesTab === "local" ? (
                <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-4 text-center">
                  <p className="text-xs text-muted-foreground">
                    {initialOnboarding.local_hermes_detected
                      ? "Local Hermes installation detected! Click once to wire Desk MCP into ~/.hermes/config.yaml."
                      : "No local ~/.hermes/config.yaml detected. Install Hermes locally or switch to Remote Gateway (Server / VPS)."}
                  </p>
                  <Button
                    size="sm"
                    onClick={() => void handleConnectLocalHermes()}
                    disabled={busy || !initialOnboarding.local_hermes_detected}
                  >
                    {busy ? "Connecting…" : "1-Click Connect Local Hermes"}
                  </Button>
                </div>
              ) : (
                <form
                  onSubmit={handleConnectRemoteHermes}
                  className="space-y-3 rounded-lg border border-border bg-muted/30 p-4"
                >
                  <Input
                    value={remoteLabel}
                    onChange={(e) => setRemoteLabel(e.target.value)}
                    placeholder="Gateway Label (e.g. Hermes Gateway)"
                    required
                  />
                  <Input
                    value={remoteUrl}
                    onChange={(e) => setRemoteUrl(e.target.value)}
                    placeholder="http://host:8642"
                    autoComplete="off"
                    spellCheck={false}
                    required
                  />
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Hermes API Server Key
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-6 px-2 text-[11px]"
                          onClick={() => {
                            void navigator.clipboard
                              .writeText(buildHermesApiKeyPrompt())
                              .then(() => {
                                setCopiedApiKeyPrompt(true);
                                window.setTimeout(() => setCopiedApiKeyPrompt(false), 2000);
                              })
                              .catch(() => undefined);
                          }}
                        >
                          {copiedApiKeyPrompt ? (
                            <>
                              <Check className="mr-1 h-3 w-3" aria-hidden="true" />
                              Prompt Copied
                            </>
                          ) : (
                            <>
                              <Copy className="mr-1 h-3 w-3" aria-hidden="true" />
                              Copy Prompt to Ask Agent
                            </>
                          )}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-6 px-2 text-[11px]"
                          onClick={() => setShowApiKeyInfo((v) => !v)}
                        >
                          <Info className="mr-1 h-3 w-3" aria-hidden="true" />
                          How is this stored?
                        </Button>
                      </div>
                    </div>
                    {showApiKeyInfo && (
                      <p className="rounded-md border border-border bg-background p-2.5 text-[11px] text-muted-foreground">
                        Your API key stays strictly on this computer inside a private <code>chmod 600</code> file under your local config directory. Valdorian Desk sends zero telemetry and never shares your key with any third party — it is only used directly between this app and your own Hermes gateway.
                      </p>
                    )}
                    <Input
                      type="password"
                      value={remoteApiKey}
                      onChange={(e) => setRemoteApiKey(e.target.value)}
                      placeholder="Paste your Hermes API_SERVER_KEY"
                      autoComplete="off"
                      spellCheck={false}
                      required
                    />
                  </div>
                  <div className="flex justify-center pt-1">
                    <Button type="submit" size="sm" disabled={busy}>
                      {busy ? "Connecting…" : "Save Gateway & Generate 5-Min Quick Connect Code"}
                    </Button>
                  </div>
                </form>
              )}

              {hermesMessage && (
                <p className="rounded-md border border-border bg-muted/40 p-3 text-xs text-foreground">
                  {hermesMessage}
                </p>
              )}

              {pairingCode && pairingPrompt && (
                <div className="space-y-2 rounded-lg border border-border bg-card p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium">5-Min Quick Connect Code:</span>
                    <code className="text-base font-bold tracking-widest">{pairingCode}</code>
                  </div>
                  <pre className="max-h-36 overflow-auto rounded bg-muted p-2 text-[11px] whitespace-pre-wrap">
                    {pairingPrompt}
                  </pre>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void navigator.clipboard.writeText(pairingPrompt)}
                  >
                    Copy Pairing Prompt
                  </Button>
                </div>
              )}

              <div className="flex justify-between pt-2">
                <Button variant="ghost" onClick={() => goToStep(auth.signed_in ? 2 : 1)}>
                  Back
                </Button>
                <Button onClick={() => goToStep(4)}>
                  {hermesConnected ? "Continue" : "Skip — Use Standalone"}
                </Button>
              </div>
            </div>
          )}

          {/* STEP 4: Ready */}
          {step === 4 && (
            <div className="space-y-5 text-center">
              <div className="space-y-2">
                <div className="flex items-center justify-center gap-2">
                  <CheckCircle2 className="h-6 w-6 text-emerald-500" aria-hidden="true" />
                  <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold outline-none">
                    Your Desk is Ready
                  </h1>
                </div>
                <p className="mx-auto max-w-md text-xs text-muted-foreground">
                  Here is a summary of your setup before stepping inside:
                </p>
              </div>

              <div className="flex flex-wrap justify-center gap-2">
                <span className="rounded-full border border-border bg-muted px-3 py-1 text-xs font-medium">
                  {auth.signed_in ? `Sync Server: ${auth.username}` : "Local-Only Mode (Offline)"}
                </span>
                <span className="rounded-full border border-border bg-muted px-3 py-1 text-xs font-medium">
                  {hermesConnected ? "Hermes AI Connected" : "Standalone Mode (No AI)"}
                </span>
              </div>

              <div className="mx-auto max-w-lg rounded-lg border border-border bg-muted/30 p-3.5 text-xs text-muted-foreground">
                <p className="font-medium text-foreground">What&apos;s waiting in your workspace</p>
                <p className="mt-1">
                  <strong>Home</strong> dashboard, <strong>Focus</strong> timer &amp; scratchpad, <strong>Boards</strong> for tasks, <strong>Calendar</strong>, <strong>Library</strong> for books &amp; notes, <strong>Lyceum</strong> for writing, and <strong>Conclave</strong> for agent chat.
                </p>
              </div>

              <p className="mx-auto max-w-md text-xs text-muted-foreground">
                You can adjust Sync, 2FA, Local App Lock, or Hermes gateways anytime in Settings.
              </p>

              <div className="mx-auto flex max-w-xs flex-col items-center gap-2 pt-2">
                <Button
                  size="lg"
                  className="w-full text-base font-semibold"
                  onClick={() => void handleFinish()}
                  disabled={busy}
                >
                  {busy ? "Opening…" : "Enter Valdorian Desk"}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => goToStep(3)}>
                  Back
                </Button>
              </div>
            </div>
          )}
        </main>
      </div>
      <SyncServerGuideModal open={guideModalOpen} onClose={() => setGuideModalOpen(false)} />
    </div>
  );
}
