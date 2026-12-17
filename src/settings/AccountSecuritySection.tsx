import { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Cloud,
  KeyRound,
  LogOut,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { ConfirmDialog } from "@/ConfirmDialog";
import { SyncAuthForm } from "@/components/SyncAuthForm";
import { Button } from "@/components/ui/button";
import { useOpenAgentDrawer } from "@/conclave/deskScope";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { SyncRecoveryFlow } from "@/sync/SyncRecoveryFlow";
import { SyncServerDeployCard } from "@/sync/SyncServerDeployCard";
import { formatBytes, quotaPercent, syncStatusLabel } from "./accountSecurityModel";
import { DeviceSessionsCard } from "./DeviceSessionsCard";
import { LocalAppLockCard } from "./LocalAppLockCard";
import { OwnerInviteModal } from "./OwnerInviteModal";
import { TotpEnrollmentDialog } from "./TotpEnrollmentDialog";
import { useAccountSecurity } from "./useAccountSecurity";

export function AccountSecuritySection() {
  const openAgentDrawer = useOpenAgentDrawer();
  const {
    auth,
    syncStatus,
    devices,
    loading,
    busy,
    error,
    setSyncStatus,
    loadAll,
    handleSignOut,
    handleSyncNow,
    handleRerunWizard,
  } = useAccountSecurity();

  const [showDeployHelp, setShowDeployHelp] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [recoveryModalMode, setRecoveryModalMode] = useState<"generate" | "import" | null>(null);

  if (loading) {
    return (
      <div className="space-y-2 rounded-lg border border-border bg-card p-4 text-xs text-muted-foreground">
        Loading Account &amp; Security settings…
      </div>
    );
  }

  const signedIn = auth?.signed_in === true;
  const pct = quotaPercent(syncStatus?.account_bytes ?? null, syncStatus?.quota_bytes ?? null);

  return (
    <div className="space-y-5">
      {error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          {error}
        </p>
      ) : null}

      {/* 1. Sync Account & E2EE Multi-Device Sync */}
      <section className="space-y-4 rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Cloud className="h-4 w-4 text-primary" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-foreground">
                {signedIn ? "Sync Account (Connected)" : "Local-Only Mode (Optional Sync)"}
              </h3>
            </div>
            <p className="text-xs text-muted-foreground">
              {signedIn
                ? `Signed in as ${auth.username} on ${auth.server_url} (${auth.device_name}).`
                : "Everything works offline on this machine with no account required. Sign in to a self-hosted Sync Server only if you want end-to-end encrypted multi-device sync."}
            </p>
          </div>
          {signedIn ? (
            <div className="flex flex-wrap gap-2">
              {auth.is_owner ? <OwnerInviteModal /> : null}
              <Button
                size="sm"
                variant="outline"
                onClick={() => setConfirmSignOut(true)}
                disabled={busy}
              >
                <LogOut className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                Sign Out
              </Button>
            </div>
          ) : null}
        </div>

        {!signedIn ? (
          <div className="space-y-4">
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
              {showDeployHelp ? (
                <SyncServerDeployCard onAskHermes={(prompt) => openAgentDrawer(prompt)} />
              ) : null}
            </div>

            <div className="border-t border-border pt-4">
              <SyncAuthForm
                onAuthenticated={() => {
                  void loadAll();
                }}
              />
            </div>
          </div>
        ) : (
          <div className="space-y-3 border-t border-border pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-medium text-foreground">
                  E2EE Sync Status: {syncStatusLabel(syncStatus, signedIn)}
                </p>
                {syncStatus?.last_synced_at ? (
                  <p className="text-[11px] text-muted-foreground">
                    Last synced: {new Date(syncStatus.last_synced_at).toLocaleString()}
                  </p>
                ) : null}
                {syncStatus?.last_error ? (
                  <p className="text-[11px] text-destructive">
                    {sanitizeDiagnosticsText(syncStatus.last_error)}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {syncStatus && !syncStatus.key_loaded ? (
                  <Button
                    size="sm"
                    onClick={() =>
                      setRecoveryModalMode(
                        syncStatus.server_key_check_initialized === true ? "import" : "generate",
                      )
                    }
                  >
                    <KeyRound className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    {syncStatus.server_key_check_initialized === true
                      ? "Import Recovery Key"
                      : "Create Recovery Key"}
                  </Button>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => void handleSyncNow()} disabled={busy}>
                    <RefreshCw
                      className={`mr-1.5 h-3.5 w-3.5 ${syncStatus?.syncing ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    />
                    Sync Now
                  </Button>
                )}
              </div>
            </div>

            {syncStatus?.held_notice && !syncStatus.last_error ? (
              <p
                role="status"
                className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300"
              >
                {syncStatus.held_notice}
              </p>
            ) : null}

            {syncStatus?.quarantined_notice && !syncStatus.last_error ? (
              <p
                role="status"
                className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300"
              >
                {syncStatus.quarantined_notice}
              </p>
            ) : null}

            {syncStatus?.deferred_notice && !syncStatus.last_error ? (
              <p
                role="status"
                className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300"
              >
                {syncStatus.deferred_notice}
              </p>
            ) : null}

            {syncStatus && syncStatus.quota_bytes ? (
              <div className="space-y-1 text-[11px] text-muted-foreground">
                <div className="flex justify-between">
                  <span>Encrypted storage used</span>
                  <span>
                    {formatBytes(syncStatus.account_bytes)} / {formatBytes(syncStatus.quota_bytes)} (
                    {pct}%)
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full w-full origin-left bg-primary transition-transform"
                    style={{ transform: `scaleX(${Math.max(0, Math.min(100, pct)) / 100})` }}
                  />
                </div>
              </div>
            ) : null}
          </div>
        )}
      </section>

      {/* 2. Two-Factor Authentication & Device Sessions (when signed in) */}
      {signedIn ? (
        <>
          <TotpEnrollmentDialog totpEnabled={auth.totp_enabled} onChanged={loadAll} />
          <DeviceSessionsCard devices={devices} onRevoked={loadAll} />
        </>
      ) : null}

      {/* 3. Local App Lock */}
      <LocalAppLockCard auth={auth} onUpdated={loadAll} />

      {/* 4. First-Run Setup Wizard */}
      <section className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-4">
        <div className="space-y-0.5">
          <h3 className="text-sm font-semibold text-foreground">Setup Wizard</h3>
          <p className="text-xs text-muted-foreground">
            Re-open the guided first-run walkthrough for Sync Account, Recovery Key, and Hermes
            setup.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => void handleRerunWizard()} disabled={busy}>
          <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          Re-run Setup Wizard
        </Button>
      </section>

      {recoveryModalMode ? (
        <SyncRecoveryFlow
          mode={recoveryModalMode}
          presentation="modal"
          onComplete={(nextStatus) => {
            if (nextStatus) {
              setSyncStatus(nextStatus);
            }
            setRecoveryModalMode(null);
            void loadAll();
          }}
          onCancel={() => setRecoveryModalMode(null)}
        />
      ) : null}

      {confirmSignOut ? (
        <ConfirmDialog
          title="Sign out of Sync Account?"
          body="Your local database stays intact on this computer, but encrypted multi-device sync will pause and your Sync Recovery Key will be cleared from this device's keychain."
          confirmLabel="Sign Out"
          onConfirm={() => {
            setConfirmSignOut(false);
            void handleSignOut();
          }}
          onCancel={() => setConfirmSignOut(false)}
        />
      ) : null}
    </div>
  );
}
