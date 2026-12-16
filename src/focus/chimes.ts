export type ChimeId = "bell" | "chime" | "bowl" | "ping" | "silent";

export type ChimeOption = {
  readonly id: ChimeId;
  readonly label: string;
};

export const CHIME_OPTIONS: readonly ChimeOption[] = [
  { id: "bell", label: "Bell" },
  { id: "chime", label: "Chime" },
  { id: "bowl", label: "Bowl" },
  { id: "ping", label: "Ping" },
  { id: "silent", label: "Silent" },
] as const;

export const CHIME_STORAGE_KEY = "valdorian.focus.chimeId.v1";
export const LEGACY_CHIME_KEY = "desk-focus-chime";

export function isChimeId(value: unknown): value is ChimeId {
  return (
    value === "bell" ||
    value === "chime" ||
    value === "bowl" ||
    value === "ping" ||
    value === "silent"
  );
}

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function getStoredChimeId(
  storage: Pick<Storage, "getItem" | "setItem"> | null | undefined = defaultStorage(),
): ChimeId {
  if (!storage) {
    return "chime";
  }
  try {
    const raw = storage.getItem(CHIME_STORAGE_KEY);
    if (isChimeId(raw)) {
      return raw;
    }
    const legacy = storage.getItem(LEGACY_CHIME_KEY);
    if (legacy === "off") {
      try {
        storage.setItem(CHIME_STORAGE_KEY, "silent");
      } catch {
        // Ignore storage write errors
      }
      return "silent";
    }
    return "chime";
  } catch {
    return "chime";
  }
}

export function setStoredChimeId(
  id: ChimeId,
  storage: Pick<Storage, "setItem"> | null | undefined = defaultStorage(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(CHIME_STORAGE_KEY, id);
    storage.setItem(LEGACY_CHIME_KEY, id === "silent" ? "off" : "on");
  } catch {
    // Ignore storage errors
  }
}

let cachedAudioContext: AudioContext | null = null;

function resolveAudioContextCtor(): (new () => AudioContext) | null {
  if (typeof globalThis === "undefined") {
    return null;
  }
  const ctor = Reflect.get(globalThis, "AudioContext");
  if (typeof ctor === "function") {
    return ctor;
  }
  return null;
}

function getOrCreateChimeAudioContext(): AudioContext | null {
  if (cachedAudioContext !== null && cachedAudioContext.state !== "closed") {
    return cachedAudioContext;
  }
  const AudioCtx = resolveAudioContextCtor();
  if (!AudioCtx) {
    return null;
  }
  cachedAudioContext = new AudioCtx();
  return cachedAudioContext;
}

/**
 * Resets the module-level cached AudioContext (primarily for deterministic unit tests).
 */
export function resetChimeAudioContext(): void {
  cachedAudioContext = null;
}

/**
 * Pre-warms and resumes the cached completion-chime AudioContext inside a user gesture
 * so asynchronous timer completion chimes are not blocked by browser/WebKit autoplay policies.
 */
export async function unlockChimeAudio(): Promise<void> {
  try {
    const ctx = getOrCreateChimeAudioContext();
    if (!ctx) {
      return;
    }
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
  } catch {
    // AudioContext unavailable or blocked
  }
}

export async function playCompletionChime(id: ChimeId): Promise<void> {
  if (id === "silent") {
    return;
  }
  try {
    const ctx = getOrCreateChimeAudioContext();
    if (!ctx) {
      return;
    }
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    const now = ctx.currentTime;

    if (id === "ping") {
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.16, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
      gain.connect(ctx.destination);

      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(880, now);
      osc.connect(gain);
      osc.start(now);
      osc.stop(now + 0.46);
      return;
    }

    if (id === "bell") {
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, now);
      master.gain.exponentialRampToValueAtTime(0.18, now + 0.02);
      master.gain.exponentialRampToValueAtTime(0.0001, now + 1.45);
      master.connect(ctx.destination);

      const partials: ReadonlyArray<{ hz: number; gain: number }> = [
        { hz: 440, gain: 0.65 },
        { hz: 880, gain: 0.25 },
        { hz: 1318.5, gain: 0.1 },
      ];
      for (const partial of partials) {
        const g = ctx.createGain();
        g.gain.setValueAtTime(partial.gain, now);
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(partial.hz, now);
        osc.connect(g);
        g.connect(master);
        osc.start(now);
        osc.stop(now + 1.46);
      }
      return;
    }

    if (id === "bowl") {
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, now);
      master.gain.exponentialRampToValueAtTime(0.2, now + 0.08);
      master.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);
      master.connect(ctx.destination);

      const partials: ReadonlyArray<{ hz: number; gain: number }> = [
        { hz: 220, gain: 0.55 },
        { hz: 222.4, gain: 0.3 },
        { hz: 440, gain: 0.1 },
        { hz: 659.25, gain: 0.05 },
      ];
      for (const partial of partials) {
        const g = ctx.createGain();
        g.gain.setValueAtTime(partial.gain, now);
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(partial.hz, now);
        osc.connect(g);
        g.connect(master);
        osc.start(now);
        osc.stop(now + 2.22);
      }
      return;
    }

    // Default "chime": gentle two-note C5 -> E5 interval
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.14, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
    gain.connect(ctx.destination);

    const osc1 = ctx.createOscillator();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(523.25, now); // C5
    osc1.connect(gain);
    osc1.start(now);
    osc1.stop(now + 0.35);

    const osc2 = ctx.createOscillator();
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(659.25, now + 0.22); // E5
    osc2.connect(gain);
    osc2.start(now + 0.22);
    osc2.stop(now + 0.9);
  } catch {
    // AudioContext unavailable or blocked
  }
}
