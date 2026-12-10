import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Navigate, Route, Routes } from "react-router";
import "./App.css";
import { AppLockOverlay } from "./components/AppLockOverlay";
import { desk, deskBridge, type AuthStatusDto, type OnboardingStateDto } from "./desk";
import { Home } from "./Home";
import { McpApprovalHost } from "./McpApprovalHost";
import { OnboardingWizard } from "./onboarding/OnboardingWizard";
import { shouldTriggerIdleLock } from "./settings/accountSecurityModel";
import { Shell } from "./Shell";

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
  | { kind: "locked"; auth: AuthStatusDto }
  | { kind: "onboarding"; auth: AuthStatusDto; onboarding: OnboardingStateDto }
  | { kind: "ready"; auth: AuthStatusDto };

export default function App() {
  const [boot, setBoot] = useState<BootPhase>({ kind: "loading" });
  const lastActivityRef = useRef<number>(Date.now());

  const loadBootState = useCallback(async () => {
    try {
      const auth = await desk.authGetStatus();
      if (auth.is_locked) {
        setBoot({ kind: "locked", auth });
        return;
      }
      const onboarding = await desk.onboardingGetState();
      if (!onboarding.completed) {
        setBoot({ kind: "onboarding", auth, onboarding });
        return;
      }
      setBoot({ kind: "ready", auth });
    } catch {
      // Fallback safely to ready local-only if preview/bootstrap fails unexpectedly
      setBoot({
        kind: "ready",
        auth: {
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
          local_lock_enabled: false,
          local_lock_timeout_secs: 0,
          is_locked: false,
        },
      });
    }
  }, []);

  useEffect(() => {
    void loadBootState();
  }, [loadBootState]);

  // Listen for onboarding reset ("Re-run Setup Wizard") and auth status updates
  useEffect(() => {
    const onRefresh = () => {
      void loadBootState();
    };
    window.addEventListener("desk:onboarding-updated", onRefresh);
    window.addEventListener("desk:auth-updated", onRefresh);

    let unlistenTauri: (() => void) | null = null;
    if (deskBridge()) {
      void import("@tauri-apps/api/event")
        .then(({ listen }) => listen("desk://onboarding-updated", onRefresh))
        .then((fn) => {
          unlistenTauri = fn;
        })
        .catch(() => undefined);
    }

    return () => {
      window.removeEventListener("desk:onboarding-updated", onRefresh);
      window.removeEventListener("desk:auth-updated", onRefresh);
      if (unlistenTauri) {
        unlistenTauri();
      }
    };
  }, [loadBootState]);

  const handleLockNow = useCallback(async () => {
    try {
      await desk.localLockLockNow();
    } catch {
      // Ignore lock errors
    }
    await loadBootState();
  }, [loadBootState]);

  // Wall-clock idle auto-lock monitor
  const activeAuth = boot.kind === "ready" || boot.kind === "onboarding" ? boot.auth : null;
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
    const interval = window.setInterval(checkIdle, 15_000);

    return () => {
      for (const evt of events) {
        window.removeEventListener(evt, recordActivity);
      }
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(interval);
    };
  }, [localLockEnabled, isLocked, idleTimeoutSecs, handleLockNow]);

  if (boot.kind === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-xs text-muted-foreground">
        Starting Valdorian Desk…
      </div>
    );
  }

  if (boot.kind === "locked") {
    return <AppLockOverlay onUnlocked={() => void loadBootState()} />;
  }

  if (boot.kind === "onboarding") {
    return (
      <OnboardingWizard
        initialAuth={boot.auth}
        initialOnboarding={boot.onboarding}
        onCompleted={() => void loadBootState()}
      />
    );
  }

  return (
    <>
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
        </Route>
      </Routes>
    </>
  );
}
