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
  type AudiobookTrack,
  type BookAudiobookState,
} from "@/desk";
import { useMediaControls } from "./mediaStatus";

export type SleepTimerPreset = null | 15 | 30 | 45 | "end";

export const AUDIOBOOK_SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5] as const;

const PAUSE_MUSIC_KEY = "valdorian.audiobook.pauseSystemMusic.v1";
const PROGRESS_SAVE_INTERVAL_MS = 5_000;
const SLEEP_FADE_WINDOW_SEC = 5;

function detectIsWindows(): boolean {
  if (typeof navigator === "undefined") {
    return false;
  }
  return /windows/i.test(navigator.userAgent);
}

export function buildDeskAudioUrl(
  bookId: number,
  trackIndex: number,
  isWindows: boolean = detectIsWindows(),
): string {
  const safeBookId = Math.max(0, Math.floor(bookId));
  const safeTrackIndex = Math.max(0, Math.floor(trackIndex));
  if (isWindows) {
    return `http://desk-audio.localhost/${safeBookId}/${safeTrackIndex}`;
  }
  return `desk-audio://localhost/${safeBookId}/${safeTrackIndex}`;
}

export function buildDeskAudioAmbientUrl(
  filename: string,
  isWindows: boolean = detectIsWindows(),
): string {
  const encoded = encodeURIComponent(filename);
  if (isWindows) {
    return `http://desk-audio.localhost/ambient/${encoded}`;
  }
  return `desk-audio://localhost/ambient/${encoded}`;
}

export function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return "00:00";
  }
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function computeSleepFadeVolume(
  baseVolume: number,
  remainingSec: number,
  fadeWindowSec = SLEEP_FADE_WINDOW_SEC,
): number {
  const safeBase = Number.isFinite(baseVolume) ? Math.max(0, Math.min(1, baseVolume)) : 1;
  if (!Number.isFinite(remainingSec) || remainingSec <= 0) {
    return 0;
  }
  if (fadeWindowSec <= 0 || remainingSec >= fadeWindowSec) {
    return safeBase;
  }
  return safeBase * Math.max(0, Math.min(1, remainingSec / fadeWindowSec));
}

function readPauseSystemMusicPref(): boolean {
  try {
    const raw = localStorage.getItem(PAUSE_MUSIC_KEY);
    return raw === null ? true : raw === "1";
  } catch {
    return true;
  }
}

export type AudiobookControlsValue = {
  activeBookId: number | null;
  activeBookTitle: string;
  tracks: readonly AudiobookTrack[];
  trackIndex: number;
  playing: boolean;
  playbackRate: number;
  sleepTimer: SleepTimerPreset;
  pauseSystemMusicOnPlay: boolean;
  getCurrentTime: () => number;
  setPauseSystemMusicOnPlay: (enabled: boolean) => void;
  loadAndPlay: (
    bookId: number,
    bookTitle: string,
    state: BookAudiobookState,
    opts?: { autoplay?: boolean; trackIndex?: number },
  ) => void;
  togglePlay: () => void;
  play: () => void;
  pause: () => void;
  seek: (seconds: number) => void;
  skipBy: (deltaSeconds: number) => void;
  selectTrack: (index: number, autoplay?: boolean) => void;
  nextTrack: () => void;
  prevTrack: () => void;
  setPlaybackRate: (rate: number) => void;
  setSleepTimer: (preset: SleepTimerPreset) => void;
  stopBook: () => void;
  clearIfBookMatches: (bookId: number) => void;
};

export type AudiobookClockValue = {
  currentTime: number;
  duration: number;
  sleepRemainingSec: number | null;
};

export type AudiobookPlayerValue = AudiobookControlsValue & AudiobookClockValue;

const AudiobookControlsContext = createContext<AudiobookControlsValue | null>(null);
const AudiobookClockContext = createContext<AudiobookClockValue | null>(null);

export function AudiobookPlayerProvider({ children }: { children: ReactNode }) {
  const host = useDesk();
  const { pushToast } = useDeskToast();
  const media = useMediaControls();

  const [activeBookId, setActiveBookId] = useState<number | null>(null);
  const [activeBookTitle, setActiveBookTitle] = useState("");
  const [tracks, setTracks] = useState<readonly AudiobookTrack[]>([]);
  const [trackIndex, setTrackIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRateState] = useState(1);
  const [sleepTimer, setSleepTimerState] = useState<SleepTimerPreset>(null);
  const [sleepEndAt, setSleepEndAt] = useState<number | null>(null);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);
  const [pauseSystemMusicOnPlay, setPauseSystemMusicOnPlayState] = useState<boolean>(() =>
    readPauseSystemMusicPref(),
  );

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const activeBookIdRef = useRef<number | null>(activeBookId);
  activeBookIdRef.current = activeBookId;
  const trackIndexRef = useRef(trackIndex);
  trackIndexRef.current = trackIndex;
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const playbackRateRef = useRef(playbackRate);
  playbackRateRef.current = playbackRate;
  const sleepTimerRef = useRef(sleepTimer);
  sleepTimerRef.current = sleepTimer;
  const pauseMusicRef = useRef(pauseSystemMusicOnPlay);
  pauseMusicRef.current = pauseSystemMusicOnPlay;
  const mediaRef = useRef(media);
  mediaRef.current = media;
  const currentTimeRef = useRef(0);
  const lastSavedAtRef = useRef(0);
  const saveTimerRef = useRef<number | null>(null);

  const getCurrentTime = useCallback((): number => {
    const raw = audioRef.current?.currentTime ?? currentTimeRef.current;
    return Number.isFinite(raw) && raw >= 0 ? raw : 0;
  }, []);

  const flushProgressNow = useCallback(
    (
      overridePos?: number,
      overrideTrack?: number,
      overrideRate?: number,
      flush = false,
    ) => {
      const bookId = activeBookIdRef.current;
      if (bookId === null || tracksRef.current.length === 0) {
        return;
      }
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const pos =
        overridePos !== undefined
          ? overridePos
          : (audioRef.current?.currentTime ?? currentTimeRef.current);
      const safePos = Number.isFinite(pos) && pos >= 0 ? pos : 0;
      const idx = overrideTrack !== undefined ? overrideTrack : trackIndexRef.current;
      const rate = overrideRate !== undefined ? overrideRate : playbackRateRef.current;
      lastSavedAtRef.current = Date.now();
      void host
        .libraryAudiobookSaveProgress(
          bookId,
          idx,
          safePos,
          rate,
          flush ? { flush: true } : undefined,
        )
        .catch(() => undefined);
    },
    [host],
  );

  const scheduleDebouncedSave = useCallback(() => {
    const now = Date.now();
    if (now - lastSavedAtRef.current >= PROGRESS_SAVE_INTERVAL_MS) {
      flushProgressNow();
      return;
    }
    if (saveTimerRef.current !== null) {
      return;
    }
    const wait = Math.max(250, PROGRESS_SAVE_INTERVAL_MS - (now - lastSavedAtRef.current));
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      flushProgressNow();
    }, wait);
  }, [flushProgressNow]);

  const maybePauseSystemMusic = useCallback(() => {
    if (!pauseMusicRef.current) {
      return;
    }
    if (mediaRef.current.isMediaPlaying()) {
      void mediaRef.current.control("pause");
    }
  }, []);

  const startElementPlayback = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || activeBookIdRef.current === null) {
      return;
    }
    audio.volume = 1;
    audio.playbackRate = playbackRateRef.current;
    maybePauseSystemMusic();
    void audio.play().catch(() => {
      setPlaying(false);
    });
  }, [maybePauseSystemMusic]);

  const loadTrackSource = useCallback(
    (bookId: number, idx: number, startSeconds: number, rate: number, autoplay: boolean) => {
      const audio = audioRef.current;
      if (!audio) {
        return;
      }
      const url = buildDeskAudioUrl(bookId, idx);
      pendingSeekRef.current = startSeconds > 0 ? startSeconds : null;
      audio.src = url;
      audio.playbackRate = rate;
      audio.volume = 1;
      audio.load();
      setCurrentTime(startSeconds > 0 ? startSeconds : 0);
      setDuration(0);
      if (autoplay) {
        maybePauseSystemMusic();
        void audio.play().catch(() => {
          setPlaying(false);
        });
      }
    },
    [maybePauseSystemMusic],
  );

  const loadAndPlay = useCallback(
    (
      bookId: number,
      bookTitle: string,
      state: BookAudiobookState,
      opts?: { autoplay?: boolean; trackIndex?: number },
    ) => {
      if (state.tracks.length === 0) {
        pushToast("No audio tracks found for this audiobook.", "error");
        return;
      }
      if (activeBookIdRef.current !== null && activeBookIdRef.current !== bookId) {
        flushProgressNow(undefined, undefined, undefined, true);
      }
      const targetIdx = Math.max(
        0,
        Math.min(state.tracks.length - 1, opts?.trackIndex ?? state.trackIndex),
      );
      const startPos =
        opts?.trackIndex !== undefined && opts.trackIndex !== state.trackIndex
          ? 0
          : Math.max(0, state.positionSeconds);
      const rate = Number.isFinite(state.playbackRate)
        ? Math.max(0.5, Math.min(3, state.playbackRate))
        : 1;
      const autoplay = opts?.autoplay ?? true;

      setActiveBookId(bookId);
      activeBookIdRef.current = bookId;
      setActiveBookTitle(bookTitle);
      setTracks(state.tracks);
      tracksRef.current = state.tracks;
      setTrackIndex(targetIdx);
      trackIndexRef.current = targetIdx;
      setPlaybackRateState(rate);
      playbackRateRef.current = rate;

      loadTrackSource(bookId, targetIdx, startPos, rate, autoplay);
    },
    [flushProgressNow, loadTrackSource, pushToast],
  );

  const play = useCallback(() => {
    startElementPlayback();
  }, [startElementPlayback]);

  const pause = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }
    audio.pause();
    audio.volume = 1;
    flushProgressNow(undefined, undefined, undefined, true);
  }, [flushProgressNow]);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || activeBookIdRef.current === null) {
      return;
    }
    if (audio.paused) {
      startElementPlayback();
    } else {
      pause();
    }
  }, [pause, startElementPlayback]);

  const seek = useCallback(
    (seconds: number) => {
      const audio = audioRef.current;
      if (!audio || activeBookIdRef.current === null || !Number.isFinite(seconds)) {
        return;
      }
      const maxTime = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : seconds;
      const clamped = Math.max(0, Math.min(maxTime, seconds));
      audio.currentTime = clamped;
      setCurrentTime(clamped);
      scheduleDebouncedSave();
    },
    [scheduleDebouncedSave],
  );

  const skipBy = useCallback(
    (deltaSeconds: number) => {
      const audio = audioRef.current;
      if (!audio || activeBookIdRef.current === null) {
        return;
      }
      const next = (audio.currentTime || 0) + deltaSeconds;
      seek(next);
    },
    [seek],
  );

  const selectTrack = useCallback(
    (index: number, autoplay = true) => {
      const bookId = activeBookIdRef.current;
      const list = tracksRef.current;
      if (bookId === null || index < 0 || index >= list.length) {
        return;
      }
      setTrackIndex(index);
      trackIndexRef.current = index;
      flushProgressNow(0, index, playbackRateRef.current);
      loadTrackSource(bookId, index, 0, playbackRateRef.current, autoplay);
    },
    [flushProgressNow, loadTrackSource],
  );

  const nextTrack = useCallback(() => {
    const next = trackIndexRef.current + 1;
    if (next < tracksRef.current.length) {
      selectTrack(next, true);
    }
  }, [selectTrack]);

  const prevTrack = useCallback(() => {
    const audio = audioRef.current;
    if (audio && audio.currentTime > 5) {
      seek(0);
      return;
    }
    const prev = trackIndexRef.current - 1;
    if (prev >= 0) {
      selectTrack(prev, true);
    } else {
      seek(0);
    }
  }, [seek, selectTrack]);

  const setPlaybackRate = useCallback(
    (rate: number) => {
      const clamped = Number.isFinite(rate) ? Math.max(0.5, Math.min(3, rate)) : 1;
      setPlaybackRateState(clamped);
      playbackRateRef.current = clamped;
      if (audioRef.current) {
        audioRef.current.playbackRate = clamped;
      }
      flushProgressNow(undefined, undefined, clamped);
    },
    [flushProgressNow],
  );

  const setSleepTimer = useCallback((preset: SleepTimerPreset) => {
    setSleepTimerState(preset);
    sleepTimerRef.current = preset;
    if (audioRef.current) {
      audioRef.current.volume = 1;
    }
    if (typeof preset === "number") {
      const endAt = Date.now() + preset * 60_000;
      setSleepEndAt(endAt);
      setSleepRemainingSec(preset * 60);
    } else {
      setSleepEndAt(null);
      setSleepRemainingSec(null);
    }
  }, []);

  const setPauseSystemMusicOnPlay = useCallback((enabled: boolean) => {
    setPauseSystemMusicOnPlayState(enabled);
    pauseMusicRef.current = enabled;
    try {
      localStorage.setItem(PAUSE_MUSIC_KEY, enabled ? "1" : "0");
    } catch {
      // Ignore storage errors
    }
  }, []);

  const stopBook = useCallback(() => {
    flushProgressNow(undefined, undefined, undefined, true);
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.volume = 1;
      audio.removeAttribute("src");
      audio.load();
    }
    setActiveBookId(null);
    activeBookIdRef.current = null;
    setActiveBookTitle("");
    setTracks([]);
    tracksRef.current = [];
    setTrackIndex(0);
    trackIndexRef.current = 0;
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setSleepTimerState(null);
    setSleepEndAt(null);
    setSleepRemainingSec(null);
  }, [flushProgressNow]);

  const clearIfBookMatches = useCallback(
    (bookId: number) => {
      if (activeBookIdRef.current === bookId) {
        stopBook();
      }
    },
    [stopBook],
  );

  // Sleep timer countdown & 5-second smooth volume fade-out
  useEffect(() => {
    if (sleepEndAt === null || !playing) {
      return;
    }
    const id = window.setInterval(() => {
      const remainingMs = sleepEndAt - Date.now();
      const remainingSec = Math.max(0, remainingMs / 1000);
      setSleepRemainingSec(Math.ceil(remainingSec));

      const audio = audioRef.current;
      if (audio) {
        audio.volume = computeSleepFadeVolume(1, remainingSec, SLEEP_FADE_WINDOW_SEC);
      }

      if (remainingMs <= 0) {
        if (audio) {
          audio.pause();
          audio.volume = 1;
        }
        setSleepTimerState(null);
        sleepTimerRef.current = null;
        setSleepEndAt(null);
        setSleepRemainingSec(null);
        flushProgressNow(undefined, undefined, undefined, true);
        pushToast("Audiobook sleep timer finished.", "info");
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [sleepEndAt, playing, flushProgressNow, pushToast]);

  // Unmount cleanup (including App Lock unmounting <Shell />): flush progress, pause & clear src
  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const bookId = activeBookIdRef.current;
      const audio = audioRef.current;
      if (bookId !== null && tracksRef.current.length > 0 && audio) {
        const pos = Number.isFinite(audio.currentTime) && audio.currentTime >= 0 ? audio.currentTime : 0;
        void host
          .libraryAudiobookSaveProgress(
            bookId,
            trackIndexRef.current,
            pos,
            playbackRateRef.current,
            { flush: true },
          )
          .catch(() => undefined);
      }
      if (audio) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      }
    };
  }, [host]);

  const controlsValue = useMemo<AudiobookControlsValue>(
    () => ({
      activeBookId,
      activeBookTitle,
      tracks,
      trackIndex,
      playing,
      playbackRate,
      sleepTimer,
      pauseSystemMusicOnPlay,
      getCurrentTime,
      setPauseSystemMusicOnPlay,
      loadAndPlay,
      togglePlay,
      play,
      pause,
      seek,
      skipBy,
      selectTrack,
      nextTrack,
      prevTrack,
      setPlaybackRate,
      setSleepTimer,
      stopBook,
      clearIfBookMatches,
    }),
    [
      activeBookId,
      activeBookTitle,
      tracks,
      trackIndex,
      playing,
      playbackRate,
      sleepTimer,
      pauseSystemMusicOnPlay,
      getCurrentTime,
      setPauseSystemMusicOnPlay,
      loadAndPlay,
      togglePlay,
      play,
      pause,
      seek,
      skipBy,
      selectTrack,
      nextTrack,
      prevTrack,
      setPlaybackRate,
      setSleepTimer,
      stopBook,
      clearIfBookMatches,
    ],
  );

  const clockValue = useMemo<AudiobookClockValue>(
    () => ({
      currentTime,
      duration,
      sleepRemainingSec,
    }),
    [currentTime, duration, sleepRemainingSec],
  );

  return (
    <AudiobookControlsContext.Provider value={controlsValue}>
      <AudiobookClockContext.Provider value={clockValue}>
      <audio
        ref={audioRef}
        crossOrigin="anonymous"
        preload="metadata"
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          if (Number.isFinite(el.duration)) {
            setDuration(el.duration);
          }
          el.playbackRate = playbackRateRef.current;
          if (pendingSeekRef.current !== null) {
            const target = pendingSeekRef.current;
            pendingSeekRef.current = null;
            if (Number.isFinite(el.duration) && el.duration > 0) {
              el.currentTime = Math.min(target, Math.max(0, el.duration - 1));
            } else {
              el.currentTime = target;
            }
            currentTimeRef.current = el.currentTime;
            setCurrentTime(el.currentTime);
          }
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          if (Number.isFinite(el.currentTime)) {
            currentTimeRef.current = el.currentTime;
            setCurrentTime(el.currentTime);
          }
          if (!el.paused) {
            scheduleDebouncedSave();
          }
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => {
          setPlaying(false);
          flushProgressNow(undefined, undefined, undefined, true);
        }}
        onEnded={() => {
          setPlaying(false);
          if (sleepTimerRef.current === "end") {
            setSleepTimerState(null);
            sleepTimerRef.current = null;
            flushProgressNow(undefined, undefined, undefined, true);
            pushToast("Audiobook paused at end of track.", "info");
            return;
          }
          const next = trackIndexRef.current + 1;
          if (next < tracksRef.current.length) {
            selectTrack(next, true);
          } else {
            flushProgressNow(0, trackIndexRef.current, playbackRateRef.current, true);
          }
        }}
      />
      {children}
      </AudiobookClockContext.Provider>
    </AudiobookControlsContext.Provider>
  );
}

export function useAudiobookControls(): AudiobookControlsValue {
  const ctx = useContext(AudiobookControlsContext);
  if (!ctx) {
    throw new Error("useAudiobookControls must be used inside AudiobookPlayerProvider");
  }
  return ctx;
}

export function useAudiobookClock(): AudiobookClockValue {
  const ctx = useContext(AudiobookClockContext);
  if (!ctx) {
    throw new Error("useAudiobookClock must be used inside AudiobookPlayerProvider");
  }
  return ctx;
}

export function useAudiobookPlayer(): AudiobookPlayerValue {
  const controls = useAudiobookControls();
  const clock = useAudiobookClock();
  return useMemo(() => ({ ...controls, ...clock }), [controls, clock]);
}
