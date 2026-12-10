import { useCallback, useEffect, useRef, useState } from "react";
import { BookOpen, Check, Copy, KeyRound, Lock, MessageSquare, RefreshCw, Server, ShieldCheck, Smartphone, UserPlus } from "lucide-react";
import { useOpenAgentDrawer } from "../conclave/deskScope";
import { ConfirmDialog } from "../ConfirmDialog";
import { SyncAuthForm } from "../components/SyncAuthForm";
import { SyncServerGuideModal } from "./SyncServerGuideModal";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { desk } from "../desk";
import type {
  AuthStatusDto,
  DeviceSessionDto,
  InviteDto,
  RecoveryKeyDto,
  SyncStatusDto,
  TotpConfirmDto,
  TotpSetupDto,
} from "../desk/types";
import { sanitizeDiagnosticsText } from "../diagnosticsFormat";
import { DISMISS_PRIORITY, useDismissLayer } from "../hooks/use-global-shortcuts";
import {
  IDLE_TIMEOUT_OPTIONS,
  buildSyncServerDockerSnippet,
  buildSyncServerHermesPrompt,
  formatBytes,
  formatEpochSeconds,
  looksLikeRecoveryKey,
  quotaPercent,
  syncStatusLabel,
} from "./accountSecurityModel";

export function AccountSecuritySection() {
  const openAgentDrawer = useOpenAgentDrawer();
  const [auth, setAuth] = useState<AuthStatusDto | null>(null);
  const [showDeployHelp, setShowDeployHelp] = useState(false);
  const [guideModalOpen, setGuideModalOpen] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatusDto | null>(null);
  const [devices, setDevices] = useState<DeviceSessionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Confirm dialogs
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<DeviceSessionDto | null>(null);

  // TOTP enrollment modal
  const [totpStep, setTotpStep] = useState<"closed" | "password" | "scan" | "backup">("closed");
  const [totpPassword, setTotpPassword] = useState("");
  const [totpSetup, setTotpSetup] = useState<TotpSetupDto | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [totpBackup, setTotpBackup] = useState<TotpConfirmDto | null>(null);
  const [backupSavedAck, setBackupSavedAck] = useState(false);

  // Disable 2FA form modal
  const [disable2faOpen, setDisable2faOpen] = useState(false);
  const [disable2faPassword, setDisable2faPassword] = useState("");
  const [disable2faCode, setDisable2faCode] = useState("");

  // Invite modal
  const [inviteResult, setInviteResult] = useState<InviteDto | null>(null);

  // Sync Recovery Key modals
  const [generatedKey, setGeneratedKey] = useState<RecoveryKeyDto | null>(null);
  const [importKeyOpen, setImportKeyOpen] = useState(false);
  const [importKeyText, setImportKeyText] = useState("");

  // Local App Lock forms
  const [lockMode, setLockMode] = useState<"idle" | "enable" | "change" | "disable">("idle");
  const [lockNotice, setLockNotice] = useState<string | null>(null);
  const [lockPass1, setLockPass1] = useState("");
  const [lockPass2, setLockPass2] = useState("");
  const [lockTimeout, setLockTimeout] = useState(900);
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const a = await desk.authGetStatus();
      setAuth(a);
      setLockTimeout(a.local_lock_timeout_secs || 900);
      if (a.signed_in) {
        const [s, d] = await Promise.all([
          desk.syncGetStatus().catch(() => null),
          desk.authListDevices().catch(() => []),
        ]);
        setSyncStatus(s);
        setDevices(d);
      } else {
        setSyncStatus(null);
        setDevices([]);
      }
    } catch (err) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const closeTotpModal = useCallback(() => {
    setTotpStep("closed");
    setTotpPassword("");
    setTotpSetup(null);
    setTotpCode("");
    setTotpBackup(null);
    setBackupSavedAck(false);
  }, []);

  const closeDisable2fa = useCallback(() => {
    setDisable2faOpen(false);
    setDisable2faPassword("");
    setDisable2faCode("");
  }, []);

  const closeImportKey = useCallback(() => {
    setImportKeyOpen(false);
    setImportKeyText("");
  }, []);

  const closeGeneratedKey = useCallback(() => {
    setGeneratedKey(null);
  }, []);

  const triggerFocusRef = useRef<HTMLElement | null>(null);
  const activeModalRef = useRef<HTMLDivElement | null>(null);
  const anyModalOpen =
    totpStep !== "closed" ||
    disable2faOpen ||
    inviteResult !== null ||
    importKeyOpen ||
    generatedKey !== null;

  useEffect(() => {
    if (anyModalOpen) {
      if (!triggerFocusRef.current && document.activeElement instanceof HTMLElement) {
        triggerFocusRef.current = document.activeElement;
      }
      const focusable = activeModalRef.current?.querySelector<HTMLElement>(
        "input, button, [tabindex]:not([tabindex='-1'])",
      );
      (focusable ?? activeModalRef.current)?.focus();
      return;
    }
    if (triggerFocusRef.current) {
      triggerFocusRef.current.focus();
      triggerFocusRef.current = null;
    }
  }, [anyModalOpen]);

  useDismissLayer("totp-enroll-modal", DISMISS_PRIORITY.blockingModal, totpStep !== "closed", closeTotpModal);
  useDismissLayer("totp-disable-modal", DISMISS_PRIORITY.blockingModal, disable2faOpen, closeDisable2fa);
  useDismissLayer("invite-modal", DISMISS_PRIORITY.blockingModal, inviteResult !== null, () => setInviteResult(null));
  useDismissLayer("sync-import-modal", DISMISS_PRIORITY.blockingModal, importKeyOpen, closeImportKey);
  useDismissLayer("sync-gen-modal", DISMISS_PRIORITY.blockingModal, generatedKey !== null, closeGeneratedKey);

  async function handleSignOut() {
    setBusy(true);
    setError(null);
    try {
      await desk.authLogout();
      setConfirmSignOut(false);
      setNotice("Signed out cleanly. Your local workspace data is untouched.");
      await loadAll();
    } catch (err) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeDevice() {
    if (!revokeTarget) return;
    setBusy(true);
    setError(null);
    try {
      await desk.authRevokeDevice(revokeTarget.id);
      setRevokeTarget(null);
      setNotice("Device session revoked.");
      await loadAll();
    } catch (err) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function handleTotpBegin(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const setup = await desk.authTotpBegin(totpPassword);
      setTotpPassword("");
      setTotpSetup(setup);
      setTotpStep("scan");
    } catch (err) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function handleTotpConfirm(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await desk.authTotpConfirm(totpCode.trim());
      setTotpCode("");
      setTotpSetup(null);
      setTotpBackup(res);
      setTotpStep("backup");
      await loadAll();
    } catch (err) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function handleTotpDisable(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await desk.authTotpDisable(disable2faPassword, disable2faCode.trim());
      closeDisable2fa();
      setNotice("Two-factor authentication disabled.");
      await loadAll();
    } catch (err) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateInvite() {
    setBusy(true);
    setError(null);
    try {
      const inv = await desk.authCreateInvite(24);
      setInviteResult(inv);
    } catch (err) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateSyncKey() {
    setBusy(true);
    setError(null);
    try {
      const dto = await desk.syncGenerateRecoveryKey();
      setGeneratedKey(dto);
      await loadAll();
    } catch (err) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function handleImportSyncKey(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const st = await desk.syncImportRecoveryKey(importKeyText);
      setSyncStatus(st);
      closeImportKey();
      setNotice("Sync Recovery Key verified and workspace synced.");
    } catch (err) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncNow() {
    setBusy(true);
    setError(null);
    try {
      const st = await desk.syncNow();
      setSyncStatus(st);
      setNotice("Workspace synced cleanly.");
    } catch (err) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function handleLocalLockSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (lockMode === "enable") {
        await desk.localLockEnable(lockPass1, lockTimeout);
        setLockNotice("Local App Lock enabled. You can lock anytime from the bottom-left sidebar.");
      } else if (lockMode === "change") {
        await desk.localLockChangePassphrase(lockPass1, lockPass2);
        setLockNotice("Local App Lock passphrase updated.");
      } else if (lockMode === "disable") {
        await desk.localLockDisable(lockPass1);
        setLockNotice("Local App Lock disabled.");
      }
      setLockMode("idle");
      setLockPass1("");
      setLockPass2("");
      await loadAll();
      window.dispatchEvent(new CustomEvent("desk:auth-updated"));
    } catch (err) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function handleTimeoutChange(secs: number) {
    setLockTimeout(secs);
    if (!auth?.local_lock_enabled) return;
    try {
      const updated = await desk.localLockUpdateTimeout(secs);
      setAuth(updated);
      window.dispatchEvent(new CustomEvent("desk:auth-updated"));
    } catch (err) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    }
  }

  async function handleRerunWizard() {
    setError(null);
    setBusy(true);
    try {
      await desk.onboardingReset();
      window.dispatchEvent(new CustomEvent("desk:onboarding-updated"));
    } catch (err) {
      const msg = sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err));
      setError(`Could not open Setup Wizard: ${msg}`);
      void desk.logFrontendError("ERROR", "settings:account", `onboardingReset failed: ${msg}`).catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyDeploySnippet() {
    try {
      await navigator.clipboard.writeText(buildSyncServerDockerSnippet());
      setCopiedSnippet(true);
      window.setTimeout(() => setCopiedSnippet(false), 2000);
    } catch {
      setError("Could not copy deploy snippet to clipboard.");
    }
  }

  const pct = quotaPercent(syncStatus?.account_bytes ?? null, syncStatus?.quota_bytes ?? null);

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Account &amp; Security</h2>
          <p className="text-xs text-muted-foreground">
            Optional self-hosted Sync Account, TOTP 2FA, Zero-Knowledge E2EE Sync, and Local App Lock.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void handleRerunWizard()}
          >
            Re-run Setup Wizard
          </Button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-xs text-destructive"
        >
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-border bg-muted/50 px-4 py-2.5 text-xs text-foreground">
          {notice}
        </div>
      )}

      {loading && !auth ? (
        <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
          Loading account &amp; security status…
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* LEFT COLUMN: Sync Account & 2FA + Sync & Encryption + Local App Lock */}
          <div className="space-y-4">
            <section className="space-y-3 rounded-xl border border-border bg-card p-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-foreground" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-foreground">Sync Account &amp; 2FA</h3>
                </div>
                {auth?.signed_in ? (
                  <div className="flex flex-wrap gap-1.5">
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                      Signed In
                    </span>
                    {auth.totp_enabled && (
                      <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[11px] font-medium text-sky-600 dark:text-sky-400">
                        2FA Active
                      </span>
                    )}
                    {auth.using_local_http && (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                        Local HTTP
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                    Local-Only Mode
                  </span>
                )}
              </div>

              {auth?.signed_in ? (
                <div className="space-y-3 text-xs">
                  <div className="space-y-1 text-muted-foreground">
                    <div>
                      Account: <span className="font-medium text-foreground">{auth.username}</span>
                      {auth.is_owner ? " (Server Owner)" : ""}
                    </div>
                    <div>
                      Sync Server: <code className="text-foreground">{auth.server_url}</code>
                    </div>
                    <div>
                      This Device: <span className="text-foreground">{auth.device_name}</span>
                    </div>
                  </div>

                  {!auth.keychain_available && (
                    <p className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-xs text-foreground">
                      OS Keychain unavailable — your session is held in RAM only. Enable{" "}
                      <code>gnome-keyring</code> or KWallet to stay signed in across restarts.
                    </p>
                  )}

                  <div className="flex flex-wrap gap-2 pt-1">
                    {!auth.totp_enabled ? (
                      <Button size="sm" onClick={() => setTotpStep("password")} disabled={busy}>
                        Enable 2FA
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setDisable2faOpen(true)}
                        disabled={busy}
                      >
                        Disable 2FA
                      </Button>
                    )}
                    {auth.is_owner && (
                      <Button size="sm" variant="outline" onClick={handleCreateInvite} disabled={busy}>
                        <UserPlus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        Create Invite
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => setConfirmSignOut(true)}
                      disabled={busy}
                    >
                      Sign Out
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3 text-xs">
                    <p className="font-medium text-foreground">
                      {auth?.needs_reauth
                        ? "Your saved session needs re-authentication."
                        : "Local-Only Mode — no account or server required."}
                    </p>
                    <p className="text-muted-foreground">
                      {auth?.needs_reauth
                        ? "Sign back in to resume syncing with your Sync Server."
                        : "Everything works 100% offline on this computer. Only connect a Sync Server if you want end-to-end encrypted sync across multiple devices (like a desktop + laptop)."}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setShowDeployHelp((open) => !open)}
                      >
                        <Server className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        {showDeployHelp ? "Hide Sync Server Guide" : "How to Run a Sync Server"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openAgentDrawer(buildSyncServerHermesPrompt())}
                      >
                        <MessageSquare className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        Ask Hermes to Deploy
                      </Button>
                    </div>
                    {showDeployHelp && (
                      <div className="space-y-2.5 border-t border-border pt-2.5 text-[11px] text-muted-foreground">
                        <p>
                          A <strong className="text-foreground">Sync Server</strong> (<code>valdorian-sync</code>) is a lightweight companion service you host on your own computer, home server, or cloud VPS.
                        </p>
                        <ol className="list-decimal space-y-1 pl-4">
                          <li>Open a terminal on the computer or server where you want to host sync.</li>
                          <li>Copy and run the commands below to start <code>valdorian-sync</code> (or use <code>sync-server/deploy/valdorian-sync.service</code> for systemd / Proxmox LXC).</li>
                          <li>Once it is running, paste that server&apos;s address into the <strong className="text-foreground">Sync Server URL</strong> field below.</li>
                        </ol>
                        <pre className="overflow-x-auto rounded border border-border bg-background p-2 font-mono text-[11px] text-foreground">
                          {buildSyncServerDockerSnippet()}
                        </pre>
                        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => void handleCopyDeploySnippet()}
                          >
                            {copiedSnippet ? (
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
                  </div>
                  <div className="border-t border-border pt-4">
                    <p className="mb-3 text-center text-xs font-medium text-muted-foreground">
                      Already have a Sync Server? Connect below:
                    </p>
                    <SyncAuthForm
                    initialServerUrl={auth?.server_url ?? ""}
                    initialUsername={auth?.username ?? ""}
                    onAuthenticated={() => {
                      setNotice("Signed into Sync Account.");
                      void loadAll();
                    }}
                  />
                  </div>
                </div>
              )}
            </section>

            {/* Sync & Encryption Card (Track 4.2) */}
            {auth?.signed_in && (
              <section className="space-y-3 rounded-xl border border-border bg-card p-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-foreground" aria-hidden="true" />
                    <h3 className="text-sm font-semibold text-foreground">
                      Zero-Knowledge E2EE Sync
                    </h3>
                  </div>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-foreground">
                    {syncStatusLabel(syncStatus, auth.signed_in)}
                  </span>
                </div>

                {syncStatus?.quota_bytes && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-muted-foreground">
                      <span>Encrypted storage</span>
                      <span>
                        {formatBytes(syncStatus.account_bytes)} / {formatBytes(syncStatus.quota_bytes)} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                )}

                {syncStatus?.last_error && (
                  <p role="alert" className="text-xs text-destructive">
                    {sanitizeDiagnosticsText(syncStatus.last_error)}
                  </p>
                )}

                <div className="flex flex-wrap gap-2">
                  {syncStatus?.key_loaded ? (
                    <Button size="sm" onClick={handleSyncNow} disabled={busy || syncStatus.syncing}>
                      <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      {syncStatus.syncing ? "Syncing…" : "Sync Now"}
                    </Button>
                  ) : syncStatus?.server_key_check_initialized === false ? (
                    <Button size="sm" onClick={handleGenerateSyncKey} disabled={busy}>
                      Initialize E2EE Sync
                    </Button>
                  ) : (
                    <Button size="sm" onClick={() => setImportKeyOpen(true)} disabled={busy}>
                      Enter Sync Recovery Key
                    </Button>
                  )}
                </div>
              </section>
            )}

            {/* Local App Lock Card */}
            <section className="space-y-3 rounded-xl border border-border bg-card p-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Lock className="h-4 w-4 text-foreground" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-foreground">Local App Lock</h3>
                </div>
                <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                  {auth?.local_lock_enabled ? "Enabled" : "Off"}
                </span>
              </div>

              <p className="text-xs text-muted-foreground">
                Choose a memorable password or PIN-phrase to lock Valdorian Desk on this computer when you step away. Stored locally only — no generator needed, and completely separate from your Sync Recovery Key.
              </p>

              {lockNotice && (
                <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-foreground">
                  {lockNotice}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <label className="text-xs text-muted-foreground" htmlFor="lock-idle-select">
                  Idle timeout:
                </label>
                <select
                  id="lock-idle-select"
                  value={lockTimeout}
                  onChange={(e) => void handleTimeoutChange(Number(e.target.value))}
                  className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground"
                >
                  {IDLE_TIMEOUT_OPTIONS.map((opt) => (
                    <option key={opt.secs} value={opt.secs}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {lockMode === "idle" ? (
                <div className="flex flex-wrap gap-2">
                  {!auth?.local_lock_enabled ? (
                    <Button size="sm" onClick={() => setLockMode("enable")}>
                      Enable Local App Lock
                    </Button>
                  ) : (
                    <>
                      <Button
                        size="sm"
                        onClick={() =>
                          void desk
                            .localLockLockNow()
                            .then(() => window.dispatchEvent(new CustomEvent("desk:auth-updated")))
                        }
                      >
                        Lock Now
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setLockMode("change")}>
                        Change Passphrase
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => setLockMode("disable")}>
                        Disable Lock
                      </Button>
                    </>
                  )}
                </div>
              ) : (
                <form onSubmit={handleLocalLockSubmit} className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
                  <Input
                    type="password"
                    value={lockPass1}
                    onChange={(e) => setLockPass1(e.target.value)}
                    placeholder={
                      lockMode === "enable"
                        ? "Choose a memorable password or PIN-phrase (min 8 chars)"
                        : "Current passphrase"
                    }
                    autoComplete="off"
                    spellCheck={false}
                    required
                  />
                  {lockMode === "change" && (
                    <Input
                      type="password"
                      value={lockPass2}
                      onChange={(e) => setLockPass2(e.target.value)}
                      placeholder="New memorable password or PIN-phrase (min 8 chars)"
                      autoComplete="off"
                      spellCheck={false}
                      required
                    />
                  )}
                  <div className="flex gap-2">
                    <Button type="submit" size="sm" disabled={busy}>
                      Save
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setLockMode("idle");
                        setLockPass1("");
                        setLockPass2("");
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </form>
              )}
            </section>
          </div>

          {/* RIGHT COLUMN: Connected Devices */}
          <section className="space-y-3 rounded-xl border border-border bg-card p-5">
            <div className="flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-foreground" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-foreground">Connected Devices</h3>
            </div>

            {!auth?.signed_in ? (
              <p className="text-xs text-muted-foreground">
                Sign in to a Sync Account to view and revoke paired Device Sessions across your desktop, laptop, and future mobile devices.
              </p>
            ) : devices.length === 0 ? (
              <p className="text-xs text-muted-foreground">No active Device Sessions found.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="py-2 pr-3 font-medium">Device</th>
                      <th className="py-2 pr-3 font-medium">Platform</th>
                      <th className="py-2 pr-3 font-medium">Last Seen</th>
                      <th className="py-2 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {devices.map((dev) => (
                      <tr key={dev.id} className="border-b border-border/50 last:border-0">
                        <td className="py-2 pr-3 font-medium text-foreground">
                          {dev.device_name}{" "}
                          {dev.is_current && (
                            <span className="ml-1 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                              Current
                            </span>
                          )}
                        </td>
                        <td className="py-2 pr-3 capitalize text-muted-foreground">{dev.platform}</td>
                        <td className="py-2 pr-3 text-muted-foreground">
                          {formatEpochSeconds(dev.last_seen_at)}
                        </td>
                        <td className="py-2 text-right">
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => setRevokeTarget(dev)}
                            disabled={busy}
                          >
                            Revoke
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Full Multi-Platform Sync Server Setup Guide */}
      <SyncServerGuideModal
        open={guideModalOpen}
        onClose={() => setGuideModalOpen(false)}
        onAskHermes={(prompt) => openAgentDrawer(prompt)}
      />

      {/* Confirm Sign Out */}
      {confirmSignOut ? (
        <ConfirmDialog
          title="Sign out of Sync Account?"
          body="This revokes your current Device Session and clears cached sync tokens from this machine. Your local boards, notes, and calendar remain untouched."
          confirmLabel="Sign Out"
          onConfirm={() => void handleSignOut()}
          onCancel={() => setConfirmSignOut(false)}
        />
      ) : null}

      {/* Confirm Revoke Device */}
      {revokeTarget ? (
        <ConfirmDialog
          title={`Revoke "${revokeTarget.device_name}"?`}
          body="That device will immediately lose access to your Sync Server and must sign in again."
          confirmLabel="Revoke Device"
          onConfirm={() => void handleRevokeDevice()}
          onCancel={() => setRevokeTarget(null)}
        />
      ) : null}

      {/* TOTP Enrollment Modal */}
      {totpStep !== "closed" && (
        <div
          ref={activeModalRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="totp-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md space-y-4 rounded-xl border border-border bg-card p-6 text-foreground shadow-xl">
            <h3 id="totp-modal-title" className="text-base font-semibold">
              Set Up Two-Factor Authentication (TOTP)
            </h3>

            {totpStep === "password" && (
              <form onSubmit={handleTotpBegin} className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  Confirm your current Sync Account password to generate a new authenticator secret.
                </p>
                <Input
                  type="password"
                  value={totpPassword}
                  onChange={(e) => setTotpPassword(e.target.value)}
                  placeholder="Current password"
                  autoComplete="off"
                  spellCheck={false}
                  autoFocus
                  required
                />
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="ghost" size="sm" onClick={closeTotpModal}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={busy}>
                    Continue
                  </Button>
                </div>
              </form>
            )}

            {totpStep === "scan" && totpSetup && (
              <form onSubmit={handleTotpConfirm} className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  Scan this QR code in Aegis, Google Authenticator, 1Password, or Bitwarden, then enter a live 6-digit code.
                </p>
                <div className="flex justify-center rounded-lg bg-white p-3">
                  <img
                    src={`data:image/png;base64,${totpSetup.qr_png_base64}`}
                    alt="TOTP 2FA QR Code"
                    className="h-44 w-44"
                  />
                </div>
                <div className="rounded-md border border-border bg-muted/40 p-2 font-mono text-xs break-all">
                  {totpSetup.secret_base32}
                </div>
                <Input
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="6-digit code"
                  autoComplete="off"
                  spellCheck={false}
                  required
                />
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="ghost" size="sm" onClick={closeTotpModal}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={busy}>
                    Activate 2FA
                  </Button>
                </div>
              </form>
            )}

            {totpStep === "backup" && totpBackup && (
              <div className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  Save these 8 single-use backup codes now. They will not be shown again.
                </p>
                <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-border bg-muted/40 p-3 font-mono text-xs">
                  {totpBackup.backup_codes.map((c) => (
                    <div key={c}>{c}</div>
                  ))}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void navigator.clipboard.writeText(totpBackup.backup_codes.join("\n"));
                    }}
                  >
                    Copy Codes
                  </Button>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={backupSavedAck}
                      onChange={(e) => setBackupSavedAck(e.target.checked)}
                    />
                    I have saved these codes
                  </label>
                </div>
                <div className="flex justify-end">
                  <Button size="sm" disabled={!backupSavedAck} onClick={closeTotpModal}>
                    Done
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Dedicated Disable 2FA Form Modal */}
      {disable2faOpen && (
        <div
          ref={activeModalRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="disable-2fa-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <form
            onSubmit={handleTotpDisable}
            className="w-full max-w-md space-y-3 rounded-xl border border-border bg-card p-6 text-foreground shadow-xl"
          >
            <h3 id="disable-2fa-title" className="text-base font-semibold">
              Disable Two-Factor Authentication
            </h3>
            <p className="text-xs text-muted-foreground">
              Enter your current password and a live 6-digit TOTP code (or unused backup code).
            </p>
            <Input
              type="password"
              value={disable2faPassword}
              onChange={(e) => setDisable2faPassword(e.target.value)}
              placeholder="Current password"
              autoComplete="off"
              spellCheck={false}
              required
            />
            <Input
              value={disable2faCode}
              onChange={(e) => setDisable2faCode(e.target.value)}
              placeholder="6-digit TOTP or backup code"
              autoComplete="off"
              spellCheck={false}
              required
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={closeDisable2fa}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" size="sm" disabled={busy}>
                Disable 2FA
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Owner Invite Modal */}
      {inviteResult && (
        <div
          ref={activeModalRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="invite-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md space-y-3 rounded-xl border border-border bg-card p-6 text-foreground shadow-xl">
            <h3 id="invite-modal-title" className="text-base font-semibold">
              One-Time Invite Code
            </h3>
            <p className="text-xs text-muted-foreground">
              Share this single-use code privately. Expires {formatEpochSeconds(inviteResult.expires_at)}.
            </p>
            <div className="rounded-md border border-border bg-muted/40 p-2 font-mono text-xs break-all">
              {inviteResult.invite_code}
            </div>
            <div className="flex justify-end gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => void navigator.clipboard.writeText(inviteResult.invite_code)}
              >
                Copy Code
              </Button>
              <Button size="sm" onClick={() => setInviteResult(null)}>
                Done
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Generated Sync Recovery Key Modal (One-Time Display) */}
      {generatedKey && (
        <div
          ref={activeModalRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="gen-key-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md space-y-3 rounded-xl border border-border bg-card p-6 text-foreground shadow-xl">
            <h3 id="gen-key-title" className="text-base font-semibold">
              Save Your Sync Recovery Key
            </h3>
            <p className="text-xs text-muted-foreground">
              This 256-bit key encrypts your workspace end-to-end. The Sync Server never sees it and cannot recover it.
            </p>
            <div className="flex justify-center rounded-lg bg-white p-3">
              <img
                src={`data:image/png;base64,${generatedKey.qr_png_base64}`}
                alt="Sync Recovery Key QR Code"
                className="h-44 w-44"
              />
            </div>
            <div className="rounded-md border border-border bg-muted/40 p-2.5 font-mono text-xs break-all">
              {generatedKey.formatted_key}
            </div>
            <div className="flex justify-end gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => void navigator.clipboard.writeText(generatedKey.formatted_key)}
              >
                Copy Key
              </Button>
              <Button size="sm" onClick={closeGeneratedKey}>
                I Saved It
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Import Sync Recovery Key Modal */}
      {importKeyOpen && (
        <div
          ref={activeModalRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-key-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <form
            onSubmit={handleImportSyncKey}
            className="w-full max-w-md space-y-3 rounded-xl border border-border bg-card p-6 text-foreground shadow-xl"
          >
            <h3 id="import-key-title" className="text-base font-semibold">
              Enter Sync Recovery Key
            </h3>
            <p className="text-xs text-muted-foreground">
              Paste your <code>VALD-XXXXX-...</code> Sync Recovery Key to unlock and sync your encrypted workspace on this device.
            </p>
            <Input
              value={importKeyText}
              onChange={(e) => setImportKeyText(e.target.value)}
              placeholder="VALD-XXXXX-XXXXX-..."
              autoComplete="off"
              spellCheck={false}
              autoFocus
              required
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={closeImportKey}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={busy || !looksLikeRecoveryKey(importKeyText)}
              >
                Verify &amp; Sync
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
