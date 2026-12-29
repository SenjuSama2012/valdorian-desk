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
import { setPreferredAudioSinkName, useRoomUiSelector } from "@/desk/roomUiState";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import {
  useDesk,
  errorMessage,
  type AudioDeviceInfo,
  type AudioDevicesSnapshot,
  type MediaAction,
  type MediaPlayerInfo,
  type MediaStatusSnapshot,
  type SystemVolumeSnapshot,
} from "../desk";

const PREFERRED_BUS_KEY = "desk-media-preferred-bus";
export const DEFAULT_AUDIO_SINK_TARGET = "@DEFAULT_AUDIO_SINK@";
const IDLE_POLL_MS = 15_000;
const FAST_POLL_MS = 3_000;
const MAX_CONSECUTIVE_VOLUME_FAILURES = 3;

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

export const EMPTY_AUDIO_DEVICES: AudioDevicesSnapshot = {
  supported: false,
  devices: [],
};

export function resolveTargetAudioSink(
  preferredSinkName: string | null,
  devices: readonly AudioDeviceInfo[],
): { targetSink: string; matchedDevice: AudioDeviceInfo | null } {
  const sinks = devices.filter((device) => device.kind === "sink");
  if (preferredSinkName) {
    const match = sinks.find((device) => device.name === preferredSinkName);
    if (match) {
      return { targetSink: String(match.id), matchedDevice: match };
    }
  }
  return { targetSink: DEFAULT_AUDIO_SINK_TARGET, matchedDevice: null };
}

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

export type MediaControlsValue = {
  setPreferredBus: (bus: string) => void;
  sendMediaAction: (action: MediaAction) => Promise<void>;
  control: (action: MediaAction) => Promise<void>;
  refreshMedia: () => Promise<void>;
  refreshSystemVolume: () => Promise<void>;
  setSystemVolume: (volume: number) => Promise<void>;
  toggleSystemMute: () => Promise<void>;
  setVolumeDragging: (dragging: boolean) => void;
  refreshAudioDevices: () => Promise<AudioDevicesSnapshot>;
  selectAudioSink: (sinkName: string | null) => void;
  isMediaPlaying: () => boolean;
  subscribeMediaPlaying: (cb: (playing: boolean) => void) => () => void;
};

export type MediaSnapshotValue = {
  media: MediaStatusSnapshot;
  activePlayer: MediaPlayerInfo | null;
  mediaChecked: boolean;
  preferredBus: string | null;
  systemVolume: SystemVolumeSnapshot;
  audioDevices: AudioDevicesSnapshot;
  audioDevicesLoading: boolean;
  audioDevicesError: string | null;
  preferredAudioSinkName: string | null;
  activeAudioSink: AudioDeviceInfo | null;
};

export type MediaStatusValue = MediaControlsValue & MediaSnapshotValue;

type FastPollControl = {
  acquireFastPoll: () => () => void;
};

const MediaControlsContext = createContext<MediaControlsValue | null>(null);
const MediaSnapshotContext = createContext<MediaSnapshotValue | null>(null);
const FastPollContext = createContext<FastPollControl | null>(null);

function computeIsPlaying(snapshot: MediaStatusSnapshot): boolean {
  const player =
    snapshot.players.find((p) => p.bus_name === snapshot.active_bus) ??
    snapshot.players[0] ??
    null;
  return player?.status === "Playing";
}

export function MediaStatusProvider({ children }: { children: ReactNode }) {
  const desk = useDesk();
  const { pushToast } = useDeskToast();
  const preferredAudioSinkName = useRoomUiSelector((s) => s.preferredAudioSinkName);

  const [media, setMedia] = useState<MediaStatusSnapshot>(EMPTY_MEDIA);
  const [systemVolume, setSystemVolumeState] = useState<SystemVolumeSnapshot>(EMPTY_SYSTEM_VOLUME);
  const [audioDevices, setAudioDevices] = useState<AudioDevicesSnapshot>(EMPTY_AUDIO_DEVICES);
  const [audioDevicesLoading, setAudioDevicesLoading] = useState<boolean>(() => desk.isDesktop);
  const [audioDevicesError, setAudioDevicesError] = useState<string | null>(null);
  const [mediaChecked, setMediaChecked] = useState<boolean>(() => !desk.isDesktop);
  const [preferredBus, setPreferredBusState] = useState<string | null>(() => readPreferredBus());
  const [fastPollActive, setFastPollActive] = useState(false);

  const preferredBusRef = useRef(preferredBus);
  preferredBusRef.current = preferredBus;
  const preferredAudioSinkNameRef = useRef(preferredAudioSinkName);
  preferredAudioSinkNameRef.current = preferredAudioSinkName;
  const audioDevicesRef = useRef(audioDevices);
  audioDevicesRef.current = audioDevices;
  const mediaSeqRef = useRef(0);
  const volumeSeqRef = useRef(0);
  const pollInFlightRef = useRef(false);
  const pollingDisabledRef = useRef(!desk.isDesktop);
  const fastCountRef = useRef(0);
  const volumeSupportedRef = useRef(desk.isDesktop);
  const consecutiveVolumeFailuresRef = useRef(0);
  const volumeDraggingRef = useRef(false);

  const setVolumeDragging = useCallback((dragging: boolean) => {
    volumeDraggingRef.current = dragging;
  }, []);

  const resolvedSink = useMemo(
    () => resolveTargetAudioSink(preferredAudioSinkName, audioDevices.devices),
    [preferredAudioSinkName, audioDevices.devices],
  );
  const targetSinkRef = useRef(resolvedSink.targetSink);
  targetSinkRef.current = resolvedSink.targetSink;

  const activeAudioSink = useMemo<AudioDeviceInfo | null>(() => {
    if (resolvedSink.matchedDevice) {
      return resolvedSink.matchedDevice;
    }
    return (
      audioDevices.devices.find((device) => device.kind === "sink" && device.is_default) ??
      audioDevices.devices.find((device) => device.kind === "sink") ??
      null
    );
  }, [resolvedSink.matchedDevice, audioDevices.devices]);

  const activeBusRef = useRef<string | null>(EMPTY_MEDIA.active_bus);
  const mediaPlayingRef = useRef(false);
  const mediaPlayingListenersRef = useRef<Set<(playing: boolean) => void>>(new Set());

  const isMediaPlaying = useCallback(() => mediaPlayingRef.current, []);

  const subscribeMediaPlaying = useCallback((cb: (playing: boolean) => void) => {
    const listeners = mediaPlayingListenersRef.current;
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  }, []);

  const applySnapshot = useCallback((snapshot: MediaStatusSnapshot) => {
    activeBusRef.current = snapshot.active_bus;
    const nextPlaying = computeIsPlaying(snapshot);
    if (nextPlaying !== mediaPlayingRef.current) {
      mediaPlayingRef.current = nextPlaying;
      for (const listener of mediaPlayingListenersRef.current) {
        listener(nextPlaying);
      }
    }
    setMedia((prev) => (mediaSnapshotsEqual(prev, snapshot) ? prev : snapshot));
  }, []);

  const refreshAudioDevices = useCallback(async (): Promise<AudioDevicesSnapshot> => {
    if (!desk.isDesktop) {
      setAudioDevices(EMPTY_AUDIO_DEVICES);
      setAudioDevicesLoading(false);
      setAudioDevicesError(null);
      return EMPTY_AUDIO_DEVICES;
    }
    setAudioDevicesLoading(true);
    setAudioDevicesError(null);
    try {
      const snap = await desk.listAudioDevices();
      audioDevicesRef.current = snap;
      setAudioDevices(snap);
      return snap;
    } catch (err: unknown) {
      setAudioDevicesError(sanitizeDiagnosticsText(errorMessage(err)));
      return audioDevicesRef.current;
    } finally {
      setAudioDevicesLoading(false);
    }
  }, [desk]);

  const runWithSinkFallback = useCallback(
    async (
      requestedTarget: string,
      op: (target: string) => Promise<SystemVolumeSnapshot>,
      options: {
        trackFailures?: boolean;
        errorPrefix?: string;
        apply: (snap: SystemVolumeSnapshot) => void;
      },
    ): Promise<void> => {
      const seq = ++volumeSeqRef.current;
      const isCurrent = () => seq === volumeSeqRef.current;
      const recordVolumeFailure = (snap?: SystemVolumeSnapshot) => {
        if (!options.trackFailures) {
          if (snap) {
            options.apply(snap);
          }
          return;
        }
        consecutiveVolumeFailuresRef.current += 1;
        if (consecutiveVolumeFailuresRef.current >= MAX_CONSECUTIVE_VOLUME_FAILURES) {
          volumeSupportedRef.current = false;
          options.apply(snap ?? EMPTY_SYSTEM_VOLUME);
        }
      };

      try {
        const snap = await op(requestedTarget);
        if (!isCurrent()) {
          return;
        }
        if (snap.supported) {
          consecutiveVolumeFailuresRef.current = 0;
          volumeSupportedRef.current = true;
          options.apply(snap);
          return;
        }
        // If a saved numeric sink ID went stale, retry @DEFAULT_AUDIO_SINK@ before counting a failure.
        if (requestedTarget !== DEFAULT_AUDIO_SINK_TARGET) {
          const fallbackSnap = await op(DEFAULT_AUDIO_SINK_TARGET);
          if (!isCurrent()) {
            return;
          }
          if (fallbackSnap.supported) {
            consecutiveVolumeFailuresRef.current = 0;
            volumeSupportedRef.current = true;
            options.apply(fallbackSnap);
          } else {
            recordVolumeFailure(fallbackSnap);
          }
          void refreshAudioDevices();
          return;
        }
        recordVolumeFailure(snap);
      } catch (err: unknown) {
        if (!isCurrent()) {
          return;
        }
        if (requestedTarget !== DEFAULT_AUDIO_SINK_TARGET) {
          try {
            const fallbackSnap = await op(DEFAULT_AUDIO_SINK_TARGET);
            if (!isCurrent()) {
              return;
            }
            if (fallbackSnap.supported) {
              consecutiveVolumeFailuresRef.current = 0;
              volumeSupportedRef.current = true;
              options.apply(fallbackSnap);
            } else {
              recordVolumeFailure(fallbackSnap);
            }
            void refreshAudioDevices();
            return;
          } catch (fallbackErr: unknown) {
            recordVolumeFailure();
            if (isCurrent() && options.errorPrefix) {
              pushToast(
                `${options.errorPrefix}: ${sanitizeDiagnosticsText(errorMessage(fallbackErr))}`,
                "error",
              );
            }
            return;
          }
        }
        recordVolumeFailure();
        if (options.errorPrefix) {
          pushToast(
            `${options.errorPrefix}: ${sanitizeDiagnosticsText(errorMessage(err))}`,
            "error",
          );
        }
      }
    },
    [pushToast, refreshAudioDevices],
  );

  const refreshSystemVolume = useCallback(
    async (targetOverride?: string) => {
      if (!desk.isDesktop || !volumeSupportedRef.current) {
        return;
      }
      if (volumeDraggingRef.current && targetOverride === undefined) {
        return;
      }
      const requestedTarget = targetOverride ?? targetSinkRef.current;
      await runWithSinkFallback(requestedTarget, (target) => desk.mediaVolumeGet(target), {
        trackFailures: true,
        apply: (snap) => {
          if (volumeDraggingRef.current) {
            return;
          }
          setSystemVolumeState((prev) =>
            prev.supported === snap.supported &&
            Math.abs(prev.volume - snap.volume) < 0.005 &&
            prev.muted === snap.muted
              ? prev
              : snap,
          );
        },
      });
    },
    [desk, runWithSinkFallback],
  );

  const setSystemVolume = useCallback(
    async (volume: number) => {
      if (!desk.isDesktop || !volumeSupportedRef.current) {
        return;
      }
      const clamped = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0;
      const target = targetSinkRef.current;
      setSystemVolumeState((prev) => ({ ...prev, volume: clamped }));
      await runWithSinkFallback(target, (sinkTarget) => desk.mediaVolumeSet(clamped, sinkTarget), {
        errorPrefix: "Volume update failed",
        apply: setSystemVolumeState,
      });
    },
    [desk, runWithSinkFallback],
  );

  const toggleSystemMute = useCallback(async () => {
    if (!desk.isDesktop || !volumeSupportedRef.current) {
      return;
    }
    const target = targetSinkRef.current;
    await runWithSinkFallback(target, (sinkTarget) => desk.mediaVolumeToggleMute(sinkTarget), {
      errorPrefix: "Mute toggle failed",
      apply: setSystemVolumeState,
    });
  }, [desk, runWithSinkFallback]);

  const selectAudioSink = useCallback(
    (sinkName: string | null) => {
      setPreferredAudioSinkName(sinkName);
      const { targetSink } = resolveTargetAudioSink(sinkName, audioDevicesRef.current.devices);
      targetSinkRef.current = targetSink;
      if (desk.isDesktop) {
        consecutiveVolumeFailuresRef.current = 0;
        volumeSupportedRef.current = true;
        void refreshSystemVolume(targetSink);
      }
    },
    [desk.isDesktop, refreshSystemVolume],
  );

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
      setAudioDevicesLoading(false);
      return;
    }
    void refreshMedia();
    void refreshAudioDevices().then((devSnap) => {
      const { targetSink } = resolveTargetAudioSink(
        preferredAudioSinkNameRef.current,
        devSnap.devices,
      );
      targetSinkRef.current = targetSink;
      void refreshSystemVolume(targetSink);
    });
  }, [desk, refreshAudioDevices, refreshMedia, refreshSystemVolume]);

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
      if ((pollingDisabledRef.current && !volumeSupportedRef.current) || !isWindowActive()) {
        return;
      }
      if (intervalId !== null) {
        return;
      }
      intervalId = window.setInterval(() => {
        if ((pollingDisabledRef.current && !volumeSupportedRef.current) || !isWindowActive()) {
          clearTimer();
          return;
        }
        if (!pollingDisabledRef.current) {
          void refreshMedia();
        }
        if (fastPollActive && volumeSupportedRef.current && !volumeDraggingRef.current) {
          void refreshSystemVolume();
        }
      }, cadenceMs);
    };

    const onResume = () => {
      if ((pollingDisabledRef.current && !volumeSupportedRef.current) || !isWindowActive()) {
        clearTimer();
        return;
      }
      if (!pollingDisabledRef.current) {
        void refreshMedia();
      }
      if (volumeSupportedRef.current && !volumeDraggingRef.current) {
        void refreshSystemVolume();
      }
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
  }, [desk.isDesktop, fastPollActive, refreshMedia, refreshSystemVolume]);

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
      const bus = activeBusRef.current;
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
    [desk, applySnapshot, pushToast],
  );

  const refreshPublic = useCallback(() => refreshMedia(), [refreshMedia]);
  const refreshSystemVolumePublic = useCallback(() => refreshSystemVolume(), [refreshSystemVolume]);

  const activePlayer = useMemo<MediaPlayerInfo | null>(
    () =>
      media.players.find((p) => p.bus_name === media.active_bus) ?? media.players[0] ?? null,
    [media],
  );

  const controlsValue = useMemo<MediaControlsValue>(
    () => ({
      setPreferredBus,
      sendMediaAction,
      control: sendMediaAction,
      refreshMedia: refreshPublic,
      refreshSystemVolume: refreshSystemVolumePublic,
      setSystemVolume,
      toggleSystemMute,
      setVolumeDragging,
      refreshAudioDevices,
      selectAudioSink,
      isMediaPlaying,
      subscribeMediaPlaying,
    }),
    [
      setPreferredBus,
      sendMediaAction,
      refreshPublic,
      refreshSystemVolumePublic,
      setSystemVolume,
      toggleSystemMute,
      setVolumeDragging,
      refreshAudioDevices,
      selectAudioSink,
      isMediaPlaying,
      subscribeMediaPlaying,
    ],
  );

  const snapshotValue = useMemo<MediaSnapshotValue>(
    () => ({
      media,
      activePlayer,
      mediaChecked,
      preferredBus,
      systemVolume,
      audioDevices,
      audioDevicesLoading,
      audioDevicesError,
      preferredAudioSinkName,
      activeAudioSink,
    }),
    [
      media,
      activePlayer,
      mediaChecked,
      preferredBus,
      systemVolume,
      audioDevices,
      audioDevicesLoading,
      audioDevicesError,
      preferredAudioSinkName,
      activeAudioSink,
    ],
  );

  const fastControl = useMemo<FastPollControl>(() => ({ acquireFastPoll }), [acquireFastPoll]);

  return (
    <FastPollContext.Provider value={fastControl}>
      <MediaControlsContext.Provider value={controlsValue}>
        <MediaSnapshotContext.Provider value={snapshotValue}>
          {children}
        </MediaSnapshotContext.Provider>
      </MediaControlsContext.Provider>
    </FastPollContext.Provider>
  );
}

export function useMediaControls(): MediaControlsValue {
  const ctx = useContext(MediaControlsContext);
  if (!ctx) {
    throw new Error("useMediaControls must be used inside MediaStatusProvider");
  }
  return ctx;
}

export function useMediaSnapshot(): MediaSnapshotValue {
  const ctx = useContext(MediaSnapshotContext);
  if (!ctx) {
    throw new Error("useMediaSnapshot must be used inside MediaStatusProvider");
  }
  return ctx;
}

export function useMediaStatus(): MediaStatusValue {
  const controls = useMediaControls();
  const snapshot = useMediaSnapshot();
  return useMemo(() => ({ ...controls, ...snapshot }), [controls, snapshot]);
}

export function useOptionalMediaStatus(): MediaStatusValue | null {
  const controls = useContext(MediaControlsContext);
  const snapshot = useContext(MediaSnapshotContext);
  return useMemo(
    () => (controls && snapshot ? { ...controls, ...snapshot } : null),
    [controls, snapshot],
  );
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
