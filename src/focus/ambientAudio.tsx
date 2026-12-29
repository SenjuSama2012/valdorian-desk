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
import { errorMessage, useDesk, type AmbientLoopEntry } from "../desk";
import { buildDeskAudioAmbientUrl, useAudiobookControls } from "./audiobookPlayer";
import { useFocusTimerControls } from "./focusTimer";
import { useMediaControls } from "./mediaStatus";

export type AmbientSoundId =
  | "rain"
  | "brown"
  | "study"
  | "cathedral"
  | "hearth"
  | "starship";

export type AmbientSoundOption = {
  readonly id: AmbientSoundId;
  readonly label: string;
};

export const AMBIENT_SOUNDS: readonly AmbientSoundOption[] = [
  { id: "rain", label: "Warm Rain" },
  { id: "brown", label: "Brown Noise" },
  { id: "study", label: "Study Hum" },
  { id: "cathedral", label: "Cathedral Drone" },
  { id: "hearth", label: "Hearth Crackle" },
  { id: "starship", label: "Starship Bridge" },
] as const;

export const AMBIENT_MIXER_KEY = "valdorian.focus.ambientMixer.v1";
const LEGACY_VOLUME_KEY = "desk-ambient-volume";
const LEGACY_MUTED_KEY = "desk-ambient-muted";
export const AUTO_DUCK_FACTOR = 0.4;
const AUTO_DUCK_RAMP_SEC = 0.35;
const DEFAULT_LAYER_VOLUME = 0.7;

export type AmbientLayerState = {
  active: boolean;
  volume: number;
};

export function isProceduralAmbientId(id: string): id is AmbientSoundId {
  return (
    id === "rain" ||
    id === "brown" ||
    id === "study" ||
    id === "cathedral" ||
    id === "hearth" ||
    id === "starship"
  );
}

export function customLoopLayerId(filename: string): string {
  return `custom:${filename}`;
}

export function parseCustomLoopFilename(layerId: string): string | null {
  if (!layerId.startsWith("custom:")) {
    return null;
  }
  const name = layerId.slice("custom:".length);
  return name.length > 0 ? name : null;
}

export function computeEffectiveAmbientGain(
  masterVolume: number,
  muted: boolean,
  ducked: boolean,
): number {
  if (muted) {
    return 0;
  }
  const clamped = Number.isFinite(masterVolume) ? Math.max(0, Math.min(1, masterVolume)) : 0;
  return ducked ? clamped * AUTO_DUCK_FACTOR : clamped;
}

type PersistedMixerPrefs = {
  volume: number;
  muted: boolean;
  autoDuck: boolean;
  autoPauseOnBreak: boolean;
  layerVolumes: Record<string, number>;
};

function clampUnit(value: number, fallback: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;
}

function readPersistedMixer(): PersistedMixerPrefs {
  const defaults: PersistedMixerPrefs = {
    volume: 0.35,
    muted: false,
    autoDuck: true,
    autoPauseOnBreak: false,
    layerVolumes: {},
  };
  try {
    const raw = localStorage.getItem(AMBIENT_MIXER_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === "object" && parsed !== null) {
        const vol = Reflect.get(parsed, "volume");
        const mut = Reflect.get(parsed, "muted");
        const duck = Reflect.get(parsed, "autoDuck");
        const pauseBreak = Reflect.get(parsed, "autoPauseOnBreak");
        const rawLayers = Reflect.get(parsed, "layerVolumes");
        const layerVolumes: Record<string, number> = {};
        if (typeof rawLayers === "object" && rawLayers !== null) {
          for (const [key, val] of Object.entries(rawLayers)) {
            if (typeof val === "number" && Number.isFinite(val)) {
              layerVolumes[key] = clampUnit(val, DEFAULT_LAYER_VOLUME);
            }
          }
        }
        return {
          volume: typeof vol === "number" ? clampUnit(vol, 0.35) : 0.35,
          muted: typeof mut === "boolean" ? mut : false,
          autoDuck: typeof duck === "boolean" ? duck : true,
          autoPauseOnBreak: typeof pauseBreak === "boolean" ? pauseBreak : false,
          layerVolumes,
        };
      }
    }
    const legacyVol = localStorage.getItem(LEGACY_VOLUME_KEY);
    const legacyMut = localStorage.getItem(LEGACY_MUTED_KEY);
    return {
      ...defaults,
      volume: legacyVol ? clampUnit(Number(legacyVol), 0.35) : 0.35,
      muted: legacyMut === "1",
    };
  } catch {
    return defaults;
  }
}

function writePersistedMixer(prefs: PersistedMixerPrefs): void {
  try {
    localStorage.setItem(AMBIENT_MIXER_KEY, JSON.stringify(prefs));
    localStorage.setItem(LEGACY_VOLUME_KEY, String(prefs.volume));
    localStorage.setItem(LEGACY_MUTED_KEY, prefs.muted ? "1" : "0");
  } catch {
    // Ignore storage errors
  }
}

function buildInitialLayers(layerVolumes: Record<string, number>): Record<string, AmbientLayerState> {
  const map: Record<string, AmbientLayerState> = {};
  for (const sound of AMBIENT_SOUNDS) {
    map[sound.id] = {
      active: false,
      volume: layerVolumes[sound.id] ?? DEFAULT_LAYER_VOLUME,
    };
  }
  for (const [id, vol] of Object.entries(layerVolumes)) {
    if (!(id in map)) {
      map[id] = { active: false, volume: vol };
    }
  }
  return map;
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

type LayerAudioHandle = {
  sources: Array<AudioScheduledSourceNode>;
  nodes: Array<AudioNode>;
  layerGain: GainNode;
  audioEl?: HTMLAudioElement;
};

function buildProceduralLayer(
  ctx: AudioContext,
  destination: AudioNode,
  id: AmbientSoundId,
  initialVolume: number,
): LayerAudioHandle {
  const layerGain = ctx.createGain();
  layerGain.gain.setValueAtTime(initialVolume, ctx.currentTime);
  layerGain.connect(destination);

  const sources: Array<AudioScheduledSourceNode> = [];
  const nodes: Array<AudioNode> = [layerGain];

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
    filter.connect(layerGain);
    src.start();
    lfo.start();
    sources.push(src, lfo);
    nodes.push(src, filter, lfo, lfoGain);
    return { sources, nodes, layerGain };
  }

  if (id === "brown") {
    const src = ctx.createBufferSource();
    src.buffer = createNoiseBuffer(ctx, "brown");
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(320, ctx.currentTime);

    src.connect(filter);
    filter.connect(layerGain);
    src.start();
    sources.push(src);
    nodes.push(src, filter);
    return { sources, nodes, layerGain };
  }

  if (id === "study") {
    const src = ctx.createBufferSource();
    src.buffer = createNoiseBuffer(ctx, "pink");
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(550, ctx.currentTime);

    src.connect(filter);
    filter.connect(layerGain);
    src.start();
    sources.push(src);
    nodes.push(src, filter);
    return { sources, nodes, layerGain };
  }

  if (id === "hearth") {
    const rumble = ctx.createBufferSource();
    rumble.buffer = createNoiseBuffer(ctx, "brown");
    rumble.loop = true;
    const low = ctx.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.setValueAtTime(190, ctx.currentTime);

    const crackle = ctx.createBufferSource();
    crackle.buffer = createNoiseBuffer(ctx, "pink");
    crackle.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.setValueAtTime(2100, ctx.currentTime);
    band.Q.setValueAtTime(1.8, ctx.currentTime);
    const crackleGain = ctx.createGain();
    crackleGain.gain.setValueAtTime(0.28, ctx.currentTime);

    const lfo = ctx.createOscillator();
    lfo.frequency.setValueAtTime(2.6, ctx.currentTime);
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(0.18, ctx.currentTime);
    lfo.connect(lfoGain);
    lfoGain.connect(crackleGain.gain);

    rumble.connect(low);
    low.connect(layerGain);
    crackle.connect(band);
    band.connect(crackleGain);
    crackleGain.connect(layerGain);

    rumble.start();
    crackle.start();
    lfo.start();
    sources.push(rumble, crackle, lfo);
    nodes.push(rumble, low, crackle, band, crackleGain, lfo, lfoGain);
    return { sources, nodes, layerGain };
  }

  if (id === "starship") {
    const hull = ctx.createBufferSource();
    hull.buffer = createNoiseBuffer(ctx, "brown");
    hull.loop = true;
    const low = ctx.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.setValueAtTime(140, ctx.currentTime);

    const engine = ctx.createOscillator();
    engine.type = "sine";
    engine.frequency.setValueAtTime(62, ctx.currentTime);
    const engineGain = ctx.createGain();
    engineGain.gain.setValueAtTime(0.22, ctx.currentTime);

    const lfo = ctx.createOscillator();
    lfo.frequency.setValueAtTime(0.12, ctx.currentTime);
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(4, ctx.currentTime);
    lfo.connect(lfoGain);
    lfoGain.connect(engine.frequency);

    hull.connect(low);
    low.connect(layerGain);
    engine.connect(engineGain);
    engineGain.connect(layerGain);

    hull.start();
    engine.start();
    lfo.start();
    sources.push(hull, engine, lfo);
    nodes.push(hull, low, engine, engineGain, lfo, lfoGain);
    return { sources, nodes, layerGain };
  }

  // cathedral: gentle low harmonic drone
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(420, ctx.currentTime);
  filter.connect(layerGain);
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
  return { sources, nodes, layerGain };
}

function buildCustomLoopLayer(
  ctx: AudioContext,
  destination: AudioNode,
  filename: string,
  initialVolume: number,
): LayerAudioHandle {
  const audioEl = new Audio();
  audioEl.crossOrigin = "anonymous";
  audioEl.loop = true;
  audioEl.src = buildDeskAudioAmbientUrl(filename);

  const mediaSource = ctx.createMediaElementSource(audioEl);
  const layerGain = ctx.createGain();
  layerGain.gain.setValueAtTime(initialVolume, ctx.currentTime);

  mediaSource.connect(layerGain);
  layerGain.connect(destination);

  void audioEl.play().catch(() => undefined);

  return {
    sources: [],
    nodes: [mediaSource, layerGain],
    layerGain,
    audioEl,
  };
}

function disposeLayerHandle(handle: LayerAudioHandle): void {
  for (const source of handle.sources) {
    try {
      source.stop();
    } catch {
      // Ignore already-stopped source
    }
  }
  if (handle.audioEl) {
    try {
      handle.audioEl.pause();
      handle.audioEl.removeAttribute("src");
      handle.audioEl.load();
    } catch {
      // Ignore cleanup error
    }
  }
  for (const node of handle.nodes) {
    try {
      node.disconnect();
    } catch {
      // Ignore already-disconnected node
    }
  }
}

export type AmbientSoundValue = {
  activeSound: AmbientSoundId | null;
  playing: boolean;
  volume: number;
  muted: boolean;
  toggleSound: (id: AmbientSoundId) => void;
  stopAmbient: () => void;
  setVolume: (next: number) => void;
  toggleMute: () => void;
  layers: Record<string, AmbientLayerState>;
  toggleLayer: (layerId: string) => void;
  setLayerVolume: (layerId: string, volume: number) => void;
  customLoops: readonly AmbientLoopEntry[];
  refreshCustomLoops: () => Promise<void>;
  autoDuck: boolean;
  setAutoDuck: (enabled: boolean) => void;
  autoPauseOnBreak: boolean;
  setAutoPauseOnBreak: (enabled: boolean) => void;
  isDucked: boolean;
};

const AmbientSoundContext = createContext<AmbientSoundValue | null>(null);

export function AmbientAudioProvider({ children }: { children: ReactNode }) {
  const host = useDesk();
  const { pushToast } = useDeskToast();
  const media = useMediaControls();
  const audiobook = useAudiobookControls();
  const timer = useFocusTimerControls();
  const [mediaPlaying, setMediaPlaying] = useState<boolean>(() => media.isMediaPlaying());

  useEffect(() => {
    setMediaPlaying(media.isMediaPlaying());
    return media.subscribeMediaPlaying(setMediaPlaying);
  }, [media]);

  const initialPrefs = useMemo(() => readPersistedMixer(), []);
  const [volume, setVolumeState] = useState<number>(initialPrefs.volume);
  const [muted, setMutedState] = useState<boolean>(initialPrefs.muted);
  const [autoDuck, setAutoDuckState] = useState<boolean>(initialPrefs.autoDuck);
  const [autoPauseOnBreak, setAutoPauseOnBreakState] = useState<boolean>(
    initialPrefs.autoPauseOnBreak,
  );
  const [layers, setLayers] = useState<Record<string, AmbientLayerState>>(() =>
    buildInitialLayers(initialPrefs.layerVolumes),
  );
  const [customLoops, setCustomLoops] = useState<readonly AmbientLoopEntry[]>([]);

  const ctxRef = useRef<AudioContext | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const layerHandlesRef = useRef<Map<string, LayerAudioHandle>>(new Map());
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const autoDuckRef = useRef(autoDuck);
  autoDuckRef.current = autoDuck;
  const autoPauseRef = useRef(autoPauseOnBreak);
  autoPauseRef.current = autoPauseOnBreak;
  const autoPausedLayersRef = useRef<string[] | null>(null);
  const wasBreakRunningRef = useRef(false);

  const shouldDuck = autoDuck && (mediaPlaying || audiobook.playing);
  const shouldDuckRef = useRef(shouldDuck);
  shouldDuckRef.current = shouldDuck;

  const persistCurrentPrefs = useCallback(
    (patch?: Partial<PersistedMixerPrefs>) => {
      const layerVolumes: Record<string, number> = {};
      for (const [id, st] of Object.entries(layersRef.current)) {
        layerVolumes[id] = st.volume;
      }
      writePersistedMixer({
        volume: patch?.volume ?? volumeRef.current,
        muted: patch?.muted ?? mutedRef.current,
        autoDuck: patch?.autoDuck ?? autoDuckRef.current,
        autoPauseOnBreak: patch?.autoPauseOnBreak ?? autoPauseRef.current,
        layerVolumes: patch?.layerVolumes ?? layerVolumes,
      });
    },
    [],
  );

  const ensureAudioGraph = useCallback(async (): Promise<{
    ctx: AudioContext;
    masterGain: GainNode;
  } | null> => {
    const AudioCtx = window.AudioContext;
    if (typeof AudioCtx !== "function") {
      pushToast("Web Audio is not available in this environment.", "error");
      return null;
    }
    if (!ctxRef.current) {
      const ctx = new AudioCtx();
      const masterGain = ctx.createGain();
      const targetGain = computeEffectiveAmbientGain(
        volumeRef.current,
        mutedRef.current,
        shouldDuckRef.current,
      );
      masterGain.gain.setValueAtTime(targetGain, ctx.currentTime);
      masterGain.connect(ctx.destination);
      ctxRef.current = ctx;
      masterGainRef.current = masterGain;
    }
    const ctx = ctxRef.current;
    const masterGain = masterGainRef.current;
    if (!masterGain) {
      return null;
    }
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    return { ctx, masterGain };
  }, [pushToast]);

  const stopLayerInternal = useCallback((layerId: string) => {
    const existing = layerHandlesRef.current.get(layerId);
    if (existing) {
      layerHandlesRef.current.delete(layerId);
      disposeLayerHandle(existing);
    }
    setLayers((prev) => {
      const current = prev[layerId];
      if (!current || !current.active) {
        return prev;
      }
      return { ...prev, [layerId]: { ...current, active: false } };
    });
  }, []);

  const startLayerInternal = useCallback(
    async (layerId: string) => {
      if (layerHandlesRef.current.has(layerId)) {
        return;
      }
      try {
        const graph = await ensureAudioGraph();
        if (!graph) {
          return;
        }
        const layerVol = layersRef.current[layerId]?.volume ?? DEFAULT_LAYER_VOLUME;
        let handle: LayerAudioHandle;
        if (isProceduralAmbientId(layerId)) {
          handle = buildProceduralLayer(graph.ctx, graph.masterGain, layerId, layerVol);
        } else {
          const filename = parseCustomLoopFilename(layerId);
          if (!filename) {
            return;
          }
          handle = buildCustomLoopLayer(graph.ctx, graph.masterGain, filename, layerVol);
        }
        layerHandlesRef.current.set(layerId, handle);
        setLayers((prev) => ({
          ...prev,
          [layerId]: { active: true, volume: prev[layerId]?.volume ?? DEFAULT_LAYER_VOLUME },
        }));
      } catch (err: unknown) {
        pushToast(`Could not start ambient layer: ${errorMessage(err)}`, "error");
      }
    },
    [ensureAudioGraph, pushToast],
  );

  const toggleLayer = useCallback(
    (layerId: string) => {
      autoPausedLayersRef.current = null;
      if (layerHandlesRef.current.has(layerId) || layersRef.current[layerId]?.active) {
        stopLayerInternal(layerId);
        return;
      }
      void startLayerInternal(layerId);
    },
    [startLayerInternal, stopLayerInternal],
  );

  const toggleSound = useCallback(
    (id: AmbientSoundId) => {
      toggleLayer(id);
    },
    [toggleLayer],
  );

  const stopAmbient = useCallback(() => {
    autoPausedLayersRef.current = null;
    for (const handle of layerHandlesRef.current.values()) {
      disposeLayerHandle(handle);
    }
    layerHandlesRef.current.clear();
    setLayers((prev) => {
      const next: Record<string, AmbientLayerState> = {};
      for (const [id, st] of Object.entries(prev)) {
        next[id] = st.active ? { ...st, active: false } : st;
      }
      return next;
    });
  }, []);

  const setLayerVolume = useCallback(
    (layerId: string, nextVol: number) => {
      const clamped = clampUnit(nextVol, DEFAULT_LAYER_VOLUME);
      const handle = layerHandlesRef.current.get(layerId);
      if (handle && ctxRef.current) {
        handle.layerGain.gain.setValueAtTime(clamped, ctxRef.current.currentTime);
      }
      setLayers((prev) => {
        const next: Record<string, AmbientLayerState> = {
          ...prev,
          [layerId]: { active: prev[layerId]?.active ?? false, volume: clamped },
        };
        const layerVolumes: Record<string, number> = {};
        for (const [id, st] of Object.entries(next)) {
          layerVolumes[id] = st.volume;
        }
        persistCurrentPrefs({ layerVolumes });
        return next;
      });
    },
    [persistCurrentPrefs],
  );

  const rampMasterGain = useCallback((nextVolume: number, nextMuted: boolean, nextDucked: boolean) => {
    const masterGain = masterGainRef.current;
    const ctx = ctxRef.current;
    if (!masterGain || !ctx) {
      return;
    }
    const target = computeEffectiveAmbientGain(nextVolume, nextMuted, nextDucked);
    const now = ctx.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setValueAtTime(masterGain.gain.value, now);
    masterGain.gain.linearRampToValueAtTime(target, now + AUTO_DUCK_RAMP_SEC);
  }, []);

  const setVolume = useCallback(
    (next: number) => {
      const clamped = clampUnit(next, 0.35);
      setVolumeState(clamped);
      volumeRef.current = clamped;
      persistCurrentPrefs({ volume: clamped });
      if (masterGainRef.current && ctxRef.current) {
        const target = computeEffectiveAmbientGain(clamped, mutedRef.current, shouldDuckRef.current);
        masterGainRef.current.gain.setValueAtTime(target, ctxRef.current.currentTime);
      }
    },
    [persistCurrentPrefs],
  );

  const toggleMute = useCallback(() => {
    setMutedState((prev) => {
      const next = !prev;
      mutedRef.current = next;
      persistCurrentPrefs({ muted: next });
      if (masterGainRef.current && ctxRef.current) {
        const target = computeEffectiveAmbientGain(volumeRef.current, next, shouldDuckRef.current);
        masterGainRef.current.gain.setValueAtTime(target, ctxRef.current.currentTime);
      }
      return next;
    });
  }, [persistCurrentPrefs]);

  const setAutoDuck = useCallback(
    (enabled: boolean) => {
      setAutoDuckState(enabled);
      autoDuckRef.current = enabled;
      persistCurrentPrefs({ autoDuck: enabled });
    },
    [persistCurrentPrefs],
  );

  const setAutoPauseOnBreak = useCallback(
    (enabled: boolean) => {
      setAutoPauseOnBreakState(enabled);
      autoPauseRef.current = enabled;
      if (!enabled) {
        autoPausedLayersRef.current = null;
      }
      persistCurrentPrefs({ autoPauseOnBreak: enabled });
    },
    [persistCurrentPrefs],
  );

  const refreshCustomLoops = useCallback(async () => {
    if (!host.isDesktop) {
      setCustomLoops([]);
      return;
    }
    try {
      const list = await host.listAmbientLoops();
      setCustomLoops(list);
      setLayers((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const entry of list) {
          const id = customLoopLayerId(entry.filename);
          if (!(id in next)) {
            next[id] = { active: false, volume: DEFAULT_LAYER_VOLUME };
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    } catch {
      // Ignore loop scan failure
    }
  }, [host]);

  useEffect(() => {
    void refreshCustomLoops();
  }, [refreshCustomLoops]);

  // Smooth 350ms Auto-Duck ramp when external media or audiobook starts/pauses
  useEffect(() => {
    rampMasterGain(volumeRef.current, mutedRef.current, shouldDuck);
  }, [shouldDuck, rampMasterGain]);

  // Auto-Pause on Focus Break (only pauses if playing; resumes only if auto-paused)
  const isBreakRunning = timer.running && timer.mode === "break";
  useEffect(() => {
    const prevBreak = wasBreakRunningRef.current;
    wasBreakRunningRef.current = isBreakRunning;

    if (!autoPauseRef.current) {
      return;
    }
    if (!prevBreak && isBreakRunning) {
      const currentlyActive = Array.from(layerHandlesRef.current.keys());
      if (currentlyActive.length > 0) {
        autoPausedLayersRef.current = currentlyActive;
        for (const id of currentlyActive) {
          stopLayerInternal(id);
        }
      }
    } else if (prevBreak && !isBreakRunning) {
      const toResume = autoPausedLayersRef.current;
      autoPausedLayersRef.current = null;
      if (toResume && toResume.length > 0) {
        for (const id of toResume) {
          void startLayerInternal(id);
        }
      }
    }
  }, [isBreakRunning, startLayerInternal, stopLayerInternal]);

  // Teardown everything on unmount
  useEffect(() => {
    const handles = layerHandlesRef.current;
    return () => {
      for (const handle of handles.values()) {
        disposeLayerHandle(handle);
      }
      handles.clear();
      if (masterGainRef.current) {
        try {
          masterGainRef.current.disconnect();
        } catch {
          // Ignore
        }
        masterGainRef.current = null;
      }
      if (ctxRef.current) {
        const ctx = ctxRef.current;
        ctxRef.current = null;
        void ctx.close().catch(() => undefined);
      }
    };
  }, []);

  const activeLayerIds = useMemo(
    () => Object.entries(layers).filter(([, st]) => st.active).map(([id]) => id),
    [layers],
  );
  const playing = activeLayerIds.length > 0;
  const activeSound = useMemo<AmbientSoundId | null>(() => {
    for (const id of activeLayerIds) {
      if (isProceduralAmbientId(id)) {
        return id;
      }
    }
    return null;
  }, [activeLayerIds]);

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
      layers,
      toggleLayer,
      setLayerVolume,
      customLoops,
      refreshCustomLoops,
      autoDuck,
      setAutoDuck,
      autoPauseOnBreak,
      setAutoPauseOnBreak,
      isDucked: shouldDuck && playing,
    }),
    [
      activeSound,
      playing,
      volume,
      muted,
      toggleSound,
      stopAmbient,
      setVolume,
      toggleMute,
      layers,
      toggleLayer,
      setLayerVolume,
      customLoops,
      refreshCustomLoops,
      autoDuck,
      setAutoDuck,
      autoPauseOnBreak,
      setAutoPauseOnBreak,
      shouldDuck,
    ],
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
