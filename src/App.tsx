import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Navigate, Route, Routes } from "react-router";
import "./App.css";
import { AppLockOverlay } from "./components/AppLockOverlay";
import { CeremonyOverlay, type CeremonyKind } from "./components/CeremonyOverlay";
import { clearCommandPaletteCache } from "./components/CommandPalette";
import { useRoomUiSelector } from "./desk/roomUiState";
import { ErrorBoundary } from "./components/RoomErrorBoundary";
import { useDesk, type AuthStatusDto, type DeskHost, type OnboardingStateDto } from "./desk";
import { sanitizeDiagnosticsText } from "./diagnosticsFormat";
import { useLook } from "./look";
import { Home, clearHomeVaultReviewCache } from "./Home";
import { CouncilStoreProvider } from "./conclave/councilStore";
import { McpApprovalProvider } from "./mcpApprovalContext";
import { McpApprovalHost } from "./McpApprovalHost";
import { shouldTriggerIdleLock } from "./settings/accountSecurityModel";
import { purgeChatDraftsFromSessionStorage } from "./conclave/conversationModel";
import { purgeCalibreUrlsFromSessionStorage } from "./desk/roomUiState";
import { purgeVoxBellFromSessionStorage } from "./desk/voxBell";
import { initProseMeasure } from "./desk/proseMeasure";
import { clearSecretClipboardNow } from "./sync/clipboardGuard";
import { Shell } from "./Shell";

const OnboardingWizard = lazy(() =>
  import("./onboarding/OnboardingWizard").then((m) => ({ default: m.OnboardingWizard })),
);

let lockDeskInFlight: Promise<void> | null = null;
const beforeDeskLockListeners = new Set<() => void>();

/**
 * Registers a synchronous cleanup callback invoked immediately when `lockDeskNow` begins
 * (before native webviews close or Rust locks state).
 */
export function registerBeforeDeskLock(cb: () => void): () => void {
  beforeDeskLockListeners.add(cb);
  return () => {
    beforeDeskLockListeners.delete(cb);
  };
}

function runBeforeDeskLockListeners(): void {
  for (const cb of [...beforeDeskLockListeners]) {
    try {
      cb();
    } catch {
      // Never block locking on a listener error
    }
  }
}

/**
 * Re-entrancy-guarded lock helper: closes native child webviews (`research` + `calibre`)
 * BEFORE locking Rust state so unmount IPC never fails against a locked host.
 */
export function lockDeskNow(host: DeskHost): Promise<void> {
  if (lockDeskInFlight) {
    return lockDeskInFlight;
  }
  const run = (async () => {
    runBeforeDeskLockListeners();
    clearCommandPaletteCache();
    clearHomeVaultReviewCache();
    void clearSecretClipboardNow();
    purgeChatDraftsFromSessionStorage();
    purgeVoxBellFromSessionStorage();
    purgeCalibreUrlsFromSessionStorage();
    await Promise.allSettled([host.researchBrowserClose(), host.calibreBrowserClose()]);
    await host.localLockLockNow();
  })().finally(() => {
    lockDeskInFlight = null;
  });
  lockDeskInFlight = run;
  return run;
}

const FocusRoom = lazy(() =>
  import("./FocusRoom").then((m) => ({ default: m.FocusRoom })),
);
const BoardsRoom = lazy(() =>
  import("./boards/BoardsRoom").then((m) => ({ default: m.BoardsRoom })),
);
const Writer = lazy(() =>
  import("./Writer").then((m) => ({ default: m.Writer })),
);
const Reader = lazy(() =>
  import("./Reader").then((m) => ({ default: m.Reader })),
);
const ChatRoom = lazy(() =>
  import("./ChatRoom").then((m) => ({ default: m.ChatRoom })),
);
const Calendar = lazy(() =>
  import("./Calendar").then((m) => ({ default: m.Calendar })),
);
const SettingsRoom = lazy(() =>
  import("./SettingsRoom").then((m) => ({ default: m.SettingsRoom })),
);
const Themes = lazy(() =>
  import("./ThemesRoom").then((m) => ({ default: m.Themes })),
);

function RoomFallback() {
  return <div className="p-6 text-xs text-muted-foreground">Loading room…</div>;
}

function RoomRoute({ id }: { id: string }) {
  if (id === "home") {
    return <Home />;
  }
  return (
    <Suspense fallback={<RoomFallback />}>
      {id === "focus" ? (
        <FocusRoom />
      ) : id === "boards" ? (
        <BoardsRoom />
      ) : id === "writing-desk" ? (
        <Writer />
      ) : id === "library" ? (
        <Reader />
      ) : id === "chat" ? (
        <ChatRoom />
      ) : id === "calendar" ? (
        <Calendar />
      ) : id === "settings" ? (
        <SettingsRoom />
      ) : (
        <Themes />
      )}
    </Suspense>
  );
}

type BootPhase =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "locked"; auth: AuthStatusDto }
  | { kind: "onboarding"; auth: AuthStatusDto; onboarding: OnboardingStateDto }
  | { kind: "ready"; auth: AuthStatusDto };

export default function App() {
  const desk = useDesk();
  const { perfCompat, setPerfCompat } = useLook();
  const ceremoniesEnabled = useRoomUiSelector((s) => s.ceremonies);
  const [boot, setBoot] = useState<BootPhase>({ kind: "loading" });
  const [ceremony, setCeremony] = useState<CeremonyKind | null>(null);
  const bootCeremonyPlayedRef = useRef(false);
  const prevBootKindRef = useRef<BootPhase["kind"]>("loading");
  const lastActivityRef = useRef<number>(Date.now());
  const closingRef = useRef(false);

  const shouldBypassCeremony = useCallback(() => {
    if (!ceremoniesEnabled || perfCompat) {
      return true;
    }
    if (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return true;
    }
    return false;
  }, [ceremoniesEnabled, perfCompat]);

  // Boot once + Lock/Unlock transitions
  useEffect(() => {
    const prev = prevBootKindRef.current;
    prevBootKindRef.current = boot.kind;
    if (boot.kind === "loading" || boot.kind === "error") {
      return;
    }
    if (!bootCeremonyPlayedRef.current) {
      bootCeremonyPlayedRef.current = true;
      if (!shouldBypassCeremony()) {
        setCeremony("boot");
      }
      return;
    }
    if (prev !== "locked" && boot.kind === "locked") {
      if (!shouldBypassCeremony()) {
        setCeremony("lock");
      }
    } else if (prev === "locked" && boot.kind === "ready") {
      if (!shouldBypassCeremony()) {
        setCeremony("unlock");
      }
    }
  }, [boot.kind, shouldBypassCeremony]);

  // Replay Ceremony event triggered from ThemesRoom
  useEffect(() => {
    const onReplay = () => {
      if (!shouldBypassCeremony()) {
        setCeremony("boot");
      }
    };
    window.addEventListener("desk:replay-ceremony", onReplay);
    return () => window.removeEventListener("desk:replay-ceremony", onReplay);
  }, [shouldBypassCeremony]);

  const loadBootState = useCallback(async () => {
    try {
      const auth = await desk.authGetStatus();
      if (auth.is_locked) {
        clearCommandPaletteCache();
        clearHomeVaultReviewCache();
        void clearSecretClipboardNow();
        purgeChatDraftsFromSessionStorage();
        purgeVoxBellFromSessionStorage();
        purgeCalibreUrlsFromSessionStorage();
        setBoot({ kind: "locked", auth });
        return;
      }
      const onboarding = await desk.onboardingGetState();
      if (!onboarding.completed) {
        setBoot({ kind: "onboarding", auth, onboarding });
        return;
      }
      setBoot({ kind: "ready", auth });
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      setBoot({
        kind: "error",
        message: sanitizeDiagnosticsText(raw) || "Unable to verify Desk startup state.",
      });
    }
  }, [desk]);

  useEffect(() => {
    initProseMeasure();
  }, []);

  useEffect(() => {
    void loadBootState();
  }, [loadBootState]);

  // Listen for onboarding reset ("Re-run Setup Wizard") and auth status updates via DeskHost
  useEffect(() => {
    const onRefresh = () => {
      void loadBootState();
    };
    const unsubOnboarding = desk.subscribe("onboarding-updated", onRefresh);
    const unsubAuth = desk.subscribe("auth-updated", (payload) => {
      if (payload?.locked === true) {
        clearCommandPaletteCache();
        clearHomeVaultReviewCache();
        void clearSecretClipboardNow();
        purgeChatDraftsFromSessionStorage();
        purgeVoxBellFromSessionStorage();
        purgeCalibreUrlsFromSessionStorage();
        setBoot((prev) => {
          if (prev.kind === "locked") {
            return prev;
          }
          const baseAuth: AuthStatusDto =
            prev.kind === "ready" || prev.kind === "onboarding"
              ? { ...prev.auth, is_locked: true }
              : {
                  signed_in: false,
                  needs_reauth: false,
                  server_url: "",
                  account_id: "",
                  username: "",
                  is_owner: false,
                  totp_enabled: false,
                  device_id: "",
                  device_name: "",
                  using_local_http: false,
                  keychain_available: true,
                  local_lock_enabled: true,
                  local_lock_timeout_secs: 0,
                  is_locked: true,
                };
          return { kind: "locked", auth: baseAuth };
        });
      }
      void loadBootState();
    });
    return () => {
      unsubOnboarding();
      unsubAuth();
    };
  }, [desk, loadBootState]);

  // App-wide Ctrl+Q (Linux/Windows) / Cmd+Q (macOS) quit shortcut active across all boot states.
  // Ignores key repeat, bypasses veil cleanly when disabled/reduced-motion/compat, allows fresh
  // second press to quit immediately, and cancels quit on capture-phase Escape inside CeremonyOverlay.
  useEffect(() => {
    const isMac =
      typeof navigator !== "undefined" && /mac/i.test(navigator.platform || navigator.userAgent);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.shiftKey) {
        return;
      }
      const matchesModifier = isMac
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey;
      if (!matchesModifier || event.key.toLowerCase() !== "q") {
        return;
      }
      event.preventDefault();
      if (event.repeat) {
        return;
      }
      if (closingRef.current || shouldBypassCeremony()) {
        closingRef.current = false;
        setCeremony(null);
        void desk.quitApp().catch(() => undefined);
        return;
      }
      closingRef.current = true;
      setCeremony("close");
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [desk, shouldBypassCeremony]);

  const handleCeremonyComplete = useCallback(() => {
    const wasClosing = closingRef.current;
    closingRef.current = false;
    setCeremony(null);
    if (wasClosing) {
      void desk.quitApp().catch(() => undefined);
    }
  }, [desk]);

  const handleCeremonyCancel = useCallback(() => {
    closingRef.current = false;
    setCeremony(null);
  }, []);

  const ceremonyNode =
    ceremony !== null ? (
      <CeremonyOverlay
        kind={ceremony}
        onComplete={handleCeremonyComplete}
        onCancel={handleCeremonyCancel}
      />
    ) : null;

  const handleLockNow = useCallback(async () => {
    try {
      await lockDeskNow(desk);
    } catch {
      // Ignore lock errors
    }
  }, [desk]);

  // Wall-clock idle auto-lock monitor
  const activeAuth = boot.kind === "ready" || boot.kind === "onboarding" ? boot.auth : null;

  // Enable Low-FX compatibility CSS immediately (even on loading/locked screens) whenever
  // Linux WebKitGTK is running in software mode.
  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }
    let cancelled = false;
    void desk
      .getLinuxGraphicsMode()
      .then((status) => {
        if (cancelled) {
          return;
        }
        const compat = status.is_linux && status.effective_mode === "software";
        setPerfCompat(compat);
        if (compat) {
          document.documentElement.dataset.perf = "compat";
        } else {
          delete document.documentElement.dataset.perf;
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [desk, setPerfCompat]);
  const localLockEnabled = activeAuth?.local_lock_enabled ?? false;
  const idleTimeoutSecs = activeAuth?.local_lock_timeout_secs ?? 0;
  const isLocked = boot.kind === "locked";

  useEffect(() => {
    if (!localLockEnabled || isLocked || idleTimeoutSecs <= 0) {
      return;
    }
    lastActivityRef.current = Date.now();

    const recordActivity = () => {
      lastActivityRef.current = Date.now();
    };
    const checkIdle = () => {
      if (
        shouldTriggerIdleLock({
          localLockEnabled,
          isLocked,
          idleTimeoutSecs,
          lastActivityMs: lastActivityRef.current,
          nowMs: Date.now(),
        })
      ) {
        void handleLockNow();
      }
    };

    const events: ReadonlyArray<keyof WindowEventMap> = [
      "pointerdown",
      "keydown",
      "mousemove",
      "wheel",
      "touchstart",
    ];
    for (const evt of events) {
      window.addEventListener(evt, recordActivity, { passive: true });
    }
    const onVisibility = () => {
      if (!document.hidden) {
        checkIdle();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", checkIdle);
    const unsubTrayRestored = desk.subscribe("tray-restored", checkIdle);
    const interval = window.setInterval(checkIdle, 15_000);

    return () => {
      for (const evt of events) {
        window.removeEventListener(evt, recordActivity);
      }
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", checkIdle);
      unsubTrayRestored();
      window.clearInterval(interval);
    };
  }, [desk, localLockEnabled, isLocked, idleTimeoutSecs, handleLockNow]);

  if (boot.kind === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-xs text-muted-foreground">
        Starting Valdorian Desk…
      </div>
    );
  }

  if (boot.kind === "error") {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background p-6 text-center">
        <div role="alert" className="max-w-md space-y-2 rounded-lg border border-destructive/40 bg-destructive/10 p-4">
          <h1 className="text-sm font-semibold text-foreground">Unable to start Valdorian Desk</h1>
          <p className="text-xs text-destructive">{boot.message}</p>
          <button
            type="button"
            onClick={() => {
              setBoot({ kind: "loading" });
              void loadBootState();
            }}
            className="mt-2 inline-flex items-center rounded-[var(--desk-radius)] border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent"
          >
            Retry
          </button>
        </div>
      </main>
    );
  }

  if (boot.kind === "locked") {
    return (
      <>
        <AppLockOverlay />
        {ceremonyNode}
      </>
    );
  }

  if (boot.kind === "onboarding") {
    return (
      <>
        <ErrorBoundary host={desk} resetKey="onboarding" variant="fullscreen" title="Setup Wizard hit an error">
          <Suspense
            fallback={
              <div className="flex min-h-screen items-center justify-center bg-background text-xs text-muted-foreground">
                Loading Setup Wizard…
              </div>
            }
          >
            <OnboardingWizard
              initialAuth={boot.auth}
              initialOnboarding={boot.onboarding}
              onCompleted={() => void loadBootState()}
            />
          </Suspense>
        </ErrorBoundary>
        {ceremonyNode}
      </>
    );
  }

  return (
    <CouncilStoreProvider>
      {ceremonyNode}
        <McpApprovalProvider>
          <McpApprovalHost />
          <Routes>
            <Route
              element={
                <Shell
                  localLockEnabled={boot.auth.local_lock_enabled}
                  onLockNow={() => void handleLockNow()}
                />
              }
            >
              <Route path="/" element={<RoomRoute id="home" />} />
              <Route path="/focus" element={<RoomRoute id="focus" />} />
              <Route path="/boards" element={<RoomRoute id="boards" />} />
              <Route path="/lyceum" element={<RoomRoute id="writing-desk" />} />
              <Route path="/writing-desk" element={<Navigate to="/lyceum" replace />} />
              <Route path="/library" element={<RoomRoute id="library" />} />
              <Route path="/chat" element={<RoomRoute id="chat" />} />
              <Route path="/calendar" element={<RoomRoute id="calendar" />} />
              <Route path="/settings" element={<RoomRoute id="settings" />} />
              <Route path="/themes" element={<RoomRoute id="themes" />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
      </McpApprovalProvider>
    </CouncilStoreProvider>
  );
}
