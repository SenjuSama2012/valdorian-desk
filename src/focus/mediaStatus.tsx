import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useDeskToast } from "@/components/ui/toast";
import {
  useDesk,
  errorMessage,
  type MediaAction,
  type MediaPlayerInfo,
  type MediaStatusSnapshot,
  type SystemVolumeSnapshot,
} from "../desk";

const PREFERRED_BUS_KEY = "desk-media-preferred-bus";
const IDLE_POLL_MS = 15_000;
const FAST_POLL_MS = 3_000;

export const EMPTY_MEDIA: MediaStatusSnapshot = {
  supported: false,
  active_bus: null,
  players: [],
};

export const EMPTY_SYSTEM_VOLUME: SystemVolumeSnapshot = {
  supported: false,
  volume: 1,
  muted: false,
};

export function mediaSnapshotsEqual(a: MediaStatusSnapshot, b: MediaStatusSnapshot): boolean {
  if (a === b) {
    return true;
  }
  if (a.supported !== b.supported || a.active_bus !== b.active_bus) {
    return false;
  }
  if (a.players.length !== b.players.length) {
    return false;
  }
  for (let i = 0; i < a.players.length; i += 1) {
    const pa = a.players[i];
    const pb = b.players[i];
    if (!pa || !pb) {
      return false;
    }
    if (
      pa.bus_name !== pb.bus_name ||
      pa.name !== pb.name ||
      pa.status !== pb.status ||
      pa.title !== pb.title ||
      pa.artist !== pb.artist ||
      (pa.length_us ?? null) !== (pb.length_us ?? null) ||
      (pa.position_us ?? null) !== (pb.position_us ?? null) ||
      (pa.art_url ?? null) !== (pb.art_url ?? null)
    ) {
      return false;
    }
  }
  return true;
}

function readPreferredBus(): string | null {
  try {
    const raw = localStorage.getItem(PREFERRED_BUS_KEY);
    return raw && raw.trim().length > 0 ? raw.trim() : null;
  } catch {
    return null;
  }
}

function isWindowActive(): boolean {
  if (typeof document === "undefined") {
    return false;
  }
  return !document.hidden && document.hasFocus();
}

export type MediaStatusValue = {
  media: MediaStatusSnapshot;
  activePlayer: MediaPlayerInfo | null;
  mediaChecked: boolean;
  preferredBus: string | null;
  setPreferredBus: (bus: string) => void;
  sendMediaAction: (action: MediaAction) => Promise<void>;
  control: (action: MediaAction) => Promise<void>;
  refreshMedia: () => Promise<void>;
  systemVolume: SystemVolumeSnapshot;
  refreshSystemVolume: () => Promise<void>;
  setSystemVolume: (volume: number) => Promise<void>;
  toggleSystemMute: () => Promise<void>;
};

type FastPollControl = {
  acquireFastPoll: () => () => void;
};

const MediaStatusContext = createContext<MediaStatusValue | null>(null);
const FastPollContext = createContext<FastPollControl | null>(null);

export function MediaStatusProvider({ children }: { children: ReactNode }) {
  const desk = useDesk();
  const { pushToast } = useDeskToast();
  const [media, setMedia] = useState<MediaStatusSnapshot>(EMPTY_MEDIA);
  const [systemVolume, setSystemVolumeState] = useState<SystemVolumeSnapshot>(EMPTY_SYSTEM_VOLUME);
  const [mediaChecked, setMediaChecked] = useState<boolean>(() => !desk.isDesktop);
  const [preferredBus, setPreferredBusState] = useState<string | null>(() => readPreferredBus());
  const [fastPollActive, setFastPollActive] = useState(false);

  const preferredBusRef = useRef(preferredBus);
  preferredBusRef.current = preferredBus;
  const mediaSeqRef = useRef(0);
  const pollInFlightRef = useRef(false);
  const pollingDisabledRef = useRef(!desk.isDesktop);
  const fastCountRef = useRef(0);
  const volumeSupportedRef = useRef(desk.isDesktop);

  const applySnapshot = useCallback((snapshot: MediaStatusSnapshot) => {
    setMedia((prev) => (mediaSnapshotsEqual(prev, snapshot) ? prev : snapshot));
  }, []);

  const refreshSystemVolume = useCallback(async () => {
    if (!desk.isDesktop || !volumeSupportedRef.current) {
      return;
    }
    try {
      const snap = await desk.mediaVolumeGet();
      if (!snap.supported) {
        volumeSupportedRef.current = false;
      }
      setSystemVolumeState((prev) =>
        prev.supported === snap.supported &&
        Math.abs(prev.volume - snap.volume) < 0.005 &&
        prev.muted === snap.muted
          ? prev
          : snap,
      );
    } catch {
      // Ignore transient volume poll errors
    }
  }, [desk]);

  const setSystemVolume = useCallback(
    async (volume: number) => {
      if (!desk.isDesktop || !volumeSupportedRef.current) {
        return;
      }
      const clamped = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0;
      setSystemVolumeState((prev) => ({ ...prev, volume: clamped }));
      try {
        const snap = await desk.mediaVolumeSet(clamped);
        setSystemVolumeState(snap);
      } catch (err: unknown) {
        pushToast(`Volume update failed: ${errorMessage(err)}`, "error");
      }
    },
    [desk, pushToast],
  );

  const toggleSystemMute = useCallback(async () => {
    if (!desk.isDesktop || !volumeSupportedRef.current) {
      return;
    }
    try {
      const snap = await desk.mediaVolumeToggleMute();
      setSystemVolumeState(snap);
    } catch (err: unknown) {
      pushToast(`Mute toggle failed: ${errorMessage(err)}`, "error");
    }
  }, [desk, pushToast]);

  const refreshMedia = useCallback(
    async (busOverride?: string | null) => {
      if (!desk.isDesktop || pollingDisabledRef.current) {
        setMediaChecked(true);
        return;
      }
      if (pollInFlightRef.current && busOverride === undefined) {
        return;
      }
      pollInFlightRef.current = true;
      const seq = ++mediaSeqRef.current;
      const targetBus = busOverride !== undefined ? busOverride : preferredBusRef.current;
      try {
        const snapshot = await desk.mediaStatus(targetBus);
        if (seq !== mediaSeqRef.current) {
          return;
        }
        applySnapshot(snapshot);
        if (!snapshot.supported) {
          pollingDisabledRef.current = true;
        }
      } catch {
        // Preserve previous media snapshot and keep polling enabled on transient IPC errors.
      } finally {
        pollInFlightRef.current = false;
        if (seq === mediaSeqRef.current) {
          setMediaChecked(true);
        }
      }
    },
    [desk, applySnapshot],
  );

  // Initial check on mount (even if launched unfocused) so mediaChecked settles promptly
  useEffect(() => {
    if (!desk.isDesktop) {
      setMediaChecked(true);
      return;
    }
    void refreshMedia();
    void refreshSystemVolume();
  }, [desk, refreshMedia, refreshSystemVolume]);

  // Visibility- and focus-gated polling loop
  useEffect(() => {
    if (!desk.isDesktop) {
      return;
    }
    const cadenceMs = fastPollActive ? FAST_POLL_MS : IDLE_POLL_MS;
    let intervalId: number | null = null;

    const clearTimer = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    };

    const startTimer = () => {
      if (pollingDisabledRef.current || !isWindowActive()) {
        return;
      }
      if (intervalId !== null) {
        return;
      }
      intervalId = window.setInterval(() => {
        if (pollingDisabledRef.current || !isWindowActive()) {
          clearTimer();
          return;
        }
        void refreshMedia();
      }, cadenceMs);
    };

    const onResume = () => {
      if (pollingDisabledRef.current || !isWindowActive()) {
        clearTimer();
        return;
      }
      void refreshMedia();
      startTimer();
    };

    const onPause = () => {
      clearTimer();
    };

    if (isWindowActive()) {
      startTimer();
    }

    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("focus", onResume);
    window.addEventListener("blur", onPause);
    return () => {
      clearTimer();
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("focus", onResume);
      window.removeEventListener("blur", onPause);
    };
  }, [fastPollActive, refreshMedia]);

  const acquireFastPoll = useCallback(() => {
    const prev = fastCountRef.current;
    fastCountRef.current = prev + 1;
    if (prev === 0) {
      setFastPollActive(true);
      if (!pollingDisabledRef.current && isWindowActive()) {
        void refreshMedia();
      }
      if (volumeSupportedRef.current) {
        void refreshSystemVolume();
      }
    }
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      fastCountRef.current = Math.max(0, fastCountRef.current - 1);
      if (fastCountRef.current === 0) {
        setFastPollActive(false);
      }
    };
  }, [refreshMedia]);

  const setPreferredBus = useCallback(
    (bus: string) => {
      const trimmed = bus.trim();
      const next = trimmed.length > 0 ? trimmed : null;
      setPreferredBusState(next);
      preferredBusRef.current = next;
      try {
        if (next) {
          localStorage.setItem(PREFERRED_BUS_KEY, next);
        } else {
          localStorage.removeItem(PREFERRED_BUS_KEY);
        }
      } catch {
        // Ignore storage errors
      }
      void refreshMedia(next);
    },
    [refreshMedia],
  );

  const sendMediaAction = useCallback(
    async (action: MediaAction) => {
      const bus = media.active_bus;
      if (!bus) {
        return;
      }
      const seq = ++mediaSeqRef.current;
      try {
        const snapshot = await desk.mediaControl(bus, action);
        if (seq === mediaSeqRef.current) {
          applySnapshot(snapshot);
        }
      } catch (err: unknown) {
        pushToast(`Media control failed: ${errorMessage(err)}`, "error");
      }
    },
    [media.active_bus, applySnapshot, pushToast],
  );

  const refreshPublic = useCallback(() => refreshMedia(), [refreshMedia]);

  const activePlayer = useMemo<MediaPlayerInfo | null>(
    () =>
      media.players.find((p) => p.bus_name === media.active_bus) ?? media.players[0] ?? null,
    [media],
  );

  const value = useMemo<MediaStatusValue>(
    () => ({
      media,
      activePlayer,
      mediaChecked,
      preferredBus,
      setPreferredBus,
      sendMediaAction,
      control: sendMediaAction,
      refreshMedia: refreshPublic,
      systemVolume,
      refreshSystemVolume,
      setSystemVolume,
      toggleSystemMute,
    }),
    [
      media,
      activePlayer,
      mediaChecked,
      preferredBus,
      setPreferredBus,
      sendMediaAction,
      refreshPublic,
      systemVolume,
      refreshSystemVolume,
      setSystemVolume,
      toggleSystemMute,
    ],
  );

  const fastControl = useMemo<FastPollControl>(() => ({ acquireFastPoll }), [acquireFastPoll]);

  return (
    <FastPollContext.Provider value={fastControl}>
      <MediaStatusContext.Provider value={value}>{children}</MediaStatusContext.Provider>
    </FastPollContext.Provider>
  );
}

export function useMediaStatus(): MediaStatusValue {
  const ctx = useContext(MediaStatusContext);
  if (!ctx) {
    throw new Error("useMediaStatus must be used inside MediaStatusProvider");
  }
  return ctx;
}

export function useFastMediaPolling(active: boolean): void {
  const control = useContext(FastPollContext);
  useEffect(() => {
    if (!active || !control) {
      return;
    }
    return control.acquireFastPoll();
  }, [active, control]);
}
