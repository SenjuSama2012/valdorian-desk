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
import { errorMessage } from "../desk";

export type AmbientSoundId = "rain" | "brown" | "study" | "cathedral";

export type AmbientSoundOption = {
  readonly id: AmbientSoundId;
  readonly label: string;
};

export const AMBIENT_SOUNDS: readonly AmbientSoundOption[] = [
  { id: "rain", label: "Warm Rain" },
  { id: "brown", label: "Brown Noise" },
  { id: "study", label: "Study Hum" },
  { id: "cathedral", label: "Cathedral Drone" },
] as const;

const AMBIENT_VOLUME_KEY = "desk-ambient-volume";
const AMBIENT_MUTED_KEY = "desk-ambient-muted";

export type AmbientSoundValue = {
  activeSound: AmbientSoundId | null;
  playing: boolean;
  volume: number;
  muted: boolean;
  toggleSound: (id: AmbientSoundId) => void;
  stopAmbient: () => void;
  setVolume: (next: number) => void;
  toggleMute: () => void;
};

const AmbientSoundContext = createContext<AmbientSoundValue | null>(null);

function readVolume(): number {
  try {
    const raw = localStorage.getItem(AMBIENT_VOLUME_KEY);
    if (!raw) {
      return 0.35;
    }
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? Math.max(0, Math.min(1, parsed)) : 0.35;
  } catch {
    return 0.35;
  }
}

function readMuted(): boolean {
  try {
    return localStorage.getItem(AMBIENT_MUTED_KEY) === "1";
  } catch {
    return false;
  }
}

function createNoiseBuffer(ctx: AudioContext, kind: "white" | "pink" | "brown"): AudioBuffer {
  const length = ctx.sampleRate * 3;
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);

  if (kind === "white") {
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  if (kind === "brown") {
    let last = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = Math.max(-1, Math.min(1, last * 3.2));
    }
    return buffer;
  }

  // Pink noise (Paul Kellet filter)
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08));
    b6 = white * 0.115926;
  }
  return buffer;
}

type ActiveAudioNodes = {
  sources: Array<AudioScheduledSourceNode>;
  nodes: Array<AudioNode>;
  masterGain: GainNode;
};

function buildSoundscape(
  ctx: AudioContext,
  id: AmbientSoundId,
  initialGain: number,
): ActiveAudioNodes {
  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(initialGain, ctx.currentTime);
  masterGain.connect(ctx.destination);

  const sources: Array<AudioScheduledSourceNode> = [];
  const nodes: Array<AudioNode> = [masterGain];

  if (id === "rain") {
    const src = ctx.createBufferSource();
    src.buffer = createNoiseBuffer(ctx, "pink");
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(950, ctx.currentTime);
    filter.Q.setValueAtTime(0.6, ctx.currentTime);

    const lfo = ctx.createOscillator();
    lfo.frequency.setValueAtTime(0.18, ctx.currentTime);
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(180, ctx.currentTime);
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    src.connect(filter);
    filter.connect(masterGain);
    src.start();
    lfo.start();
    sources.push(src, lfo);
    nodes.push(src, filter, lfo, lfoGain);
    return { sources, nodes, masterGain };
  }

  if (id === "brown") {
    const src = ctx.createBufferSource();
    src.buffer = createNoiseBuffer(ctx, "brown");
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(320, ctx.currentTime);

    src.connect(filter);
    filter.connect(masterGain);
    src.start();
    sources.push(src);
    nodes.push(src, filter);
    return { sources, nodes, masterGain };
  }

  if (id === "study") {
    const src = ctx.createBufferSource();
    src.buffer = createNoiseBuffer(ctx, "pink");
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(550, ctx.currentTime);

    src.connect(filter);
    filter.connect(masterGain);
    src.start();
    sources.push(src);
    nodes.push(src, filter);
    return { sources, nodes, masterGain };
  }

  // cathedral: gentle low harmonic drone
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(420, ctx.currentTime);
  filter.connect(masterGain);
  nodes.push(filter);

  const freqs: ReadonlyArray<{ hz: number; type: OscillatorType; gain: number }> = [
    { hz: 110, type: "sine", gain: 0.28 },
    { hz: 164.81, type: "triangle", gain: 0.14 },
    { hz: 220.4, type: "sine", gain: 0.1 },
  ];
  for (const tone of freqs) {
    const osc = ctx.createOscillator();
    osc.type = tone.type;
    osc.frequency.setValueAtTime(tone.hz, ctx.currentTime);
    const toneGain = ctx.createGain();
    toneGain.gain.setValueAtTime(tone.gain, ctx.currentTime);
    osc.connect(toneGain);
    toneGain.connect(filter);
    osc.start();
    sources.push(osc);
    nodes.push(osc, toneGain);
  }
  return { sources, nodes, masterGain };
}

export function AmbientAudioProvider({ children }: { children: ReactNode }) {
  const { pushToast } = useDeskToast();
  const [activeSound, setActiveSound] = useState<AmbientSoundId | null>(null);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolumeState] = useState<number>(() => readVolume());
  const [muted, setMutedState] = useState<boolean>(() => readMuted());

  const ctxRef = useRef<AudioContext | null>(null);
  const activeNodesRef = useRef<ActiveAudioNodes | null>(null);
  const playSeqRef = useRef(0);
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const activeSoundRef = useRef(activeSound);
  activeSoundRef.current = activeSound;

  const teardownNodes = useCallback(() => {
    const active = activeNodesRef.current;
    if (!active) {
      return;
    }
    activeNodesRef.current = null;
    for (const source of active.sources) {
      try {
        source.stop();
      } catch {
        // Ignore already-stopped source
      }
    }
    for (const node of active.nodes) {
      try {
        node.disconnect();
      } catch {
        // Ignore already-disconnected node
      }
    }
  }, []);

  const stopAmbient = useCallback(() => {
    playSeqRef.current += 1;
    teardownNodes();
    setActiveSound(null);
    setPlaying(false);
  }, [teardownNodes]);

  const toggleSound = useCallback(
    (id: AmbientSoundId) => {
      if (activeSoundRef.current === id) {
        stopAmbient();
        return;
      }
      const seq = ++playSeqRef.current;
      teardownNodes();

      const start = async () => {
        try {
          const AudioCtx = window.AudioContext;
          if (typeof AudioCtx !== "function") {
            pushToast("Web Audio is not available in this environment.", "error");
            return;
          }
          if (!ctxRef.current) {
            ctxRef.current = new AudioCtx();
          }
          const ctx = ctxRef.current;
          if (ctx.state === "suspended") {
            await ctx.resume();
          }
          if (seq !== playSeqRef.current) {
            return;
          }
          const gain = mutedRef.current ? 0 : volumeRef.current;
          activeNodesRef.current = buildSoundscape(ctx, id, gain);
          setActiveSound(id);
          setPlaying(true);
        } catch (err: unknown) {
          if (seq !== playSeqRef.current) {
            return;
          }
          teardownNodes();
          setActiveSound(null);
          setPlaying(false);
          pushToast(`Could not start ambient audio: ${errorMessage(err)}`, "error");
        }
      };

      void start();
    },
    [pushToast, stopAmbient, teardownNodes],
  );

  const setVolume = useCallback((next: number) => {
    const clamped = Math.max(0, Math.min(1, next));
    setVolumeState(clamped);
    try {
      localStorage.setItem(AMBIENT_VOLUME_KEY, String(clamped));
    } catch {
      // Ignore storage errors
    }
    if (activeNodesRef.current && ctxRef.current && !mutedRef.current) {
      activeNodesRef.current.masterGain.gain.setValueAtTime(clamped, ctxRef.current.currentTime);
    }
  }, []);

  const toggleMute = useCallback(() => {
    setMutedState((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(AMBIENT_MUTED_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors
      }
      if (activeNodesRef.current && ctxRef.current) {
        activeNodesRef.current.masterGain.gain.setValueAtTime(
          next ? 0 : volumeRef.current,
          ctxRef.current.currentTime,
        );
      }
      return next;
    });
  }, []);

  useEffect(() => {
    return () => {
      playSeqRef.current += 1;
      teardownNodes();
      if (ctxRef.current) {
        const ctx = ctxRef.current;
        ctxRef.current = null;
        void ctx.close().catch(() => undefined);
      }
    };
  }, [teardownNodes]);

  const value = useMemo<AmbientSoundValue>(
    () => ({
      activeSound,
      playing,
      volume,
      muted,
      toggleSound,
      stopAmbient,
      setVolume,
      toggleMute,
    }),
    [activeSound, playing, volume, muted, toggleSound, stopAmbient, setVolume, toggleMute],
  );

  return <AmbientSoundContext.Provider value={value}>{children}</AmbientSoundContext.Provider>;
}

export function useAmbientSound(): AmbientSoundValue {
  const ctx = useContext(AmbientSoundContext);
  if (!ctx) {
    throw new Error("useAmbientSound must be used inside AmbientAudioProvider");
  }
  return ctx;
}
