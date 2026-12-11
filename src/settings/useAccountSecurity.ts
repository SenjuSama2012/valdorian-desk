import { useCallback, useEffect, useState } from "react";
import { useDesk, type AuthStatusDto, type DeviceSessionDto, type SyncStatusDto } from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";

export function useAccountSecurity() {
  const desk = useDesk();
  const [auth, setAuth] = useState<AuthStatusDto | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatusDto | null>(null);
  const [devices, setDevices] = useState<DeviceSessionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const nextAuth = await desk.authGetStatus();
      setAuth(nextAuth);
      if (nextAuth.signed_in) {
        const [nextSync, nextDevices] = await Promise.all([
          desk.syncGetStatus().catch(() => null),
          desk.authListDevices().catch(() => [] as DeviceSessionDto[]),
        ]);
        setSyncStatus(nextSync);
        setDevices(nextDevices);
      } else {
        setSyncStatus(null);
        setDevices([]);
      }
    } catch (err: unknown) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setLoading(false);
    }
  }, [desk]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSignOut = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await desk.authLogout();
      if (typeof window !== "undefined") {
        try {
          window.localStorage.removeItem("valdorian:home-scratchpad:v1");
        } catch {
          // Ignore storage unavailability during sign-out cleanup.
        }
      }
      await loadAll();
    } catch (err: unknown) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }, [desk, loadAll]);

  const handleSyncNow = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await desk.syncNow();
      setSyncStatus(next);
    } catch (err: unknown) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }, [desk]);

  const handleRerunWizard = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await desk.onboardingReset();
    } catch (err: unknown) {
      const msg = sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err));
      setError(`Could not open Setup Wizard: ${msg}`);
      void desk
        .logFrontendError("ERROR", "settings:account", `onboardingReset failed: ${msg}`, null)
        .catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }, [desk]);

  return {
    auth,
    syncStatus,
    devices,
    loading,
    busy,
    error,
    setError,
    setSyncStatus,
    loadAll,
    handleSignOut,
    handleSyncNow,
    handleRerunWizard,
  };
}
