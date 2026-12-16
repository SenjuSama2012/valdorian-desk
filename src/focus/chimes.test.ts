import { afterEach, describe, expect, test } from "bun:test";
import {
  CHIME_OPTIONS,
  CHIME_STORAGE_KEY,
  LEGACY_CHIME_KEY,
  getStoredChimeId,
  isChimeId,
  playCompletionChime,
  resetChimeAudioContext,
  setStoredChimeId,
  unlockChimeAudio,
} from "./chimes";

class FakeAudioParam {
  setValueAtTime(_value: number, _startTime: number): this {
    return this;
  }
  exponentialRampToValueAtTime(_value: number, _endTime: number): this {
    return this;
  }
}

class FakeGainNode {
  gain = new FakeAudioParam();
  connect(_dest: unknown): void {}
}

class FakeOscillatorNode {
  type: OscillatorType = "sine";
  frequency = new FakeAudioParam();
  started = false;
  stopped = false;
  connect(_dest: unknown): void {}
  start(_when?: number): void {
    this.started = true;
  }
  stop(_when?: number): void {
    this.stopped = true;
  }
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  state: AudioContextState = "suspended";
  currentTime = 1.25;
  destination = {};
  resumeCalls = 0;
  closeCalls = 0;
  oscillators: FakeOscillatorNode[] = [];
  eventOrder: string[] = [];

  constructor() {
    FakeAudioContext.instances.push(this);
  }

  async resume(): Promise<void> {
    this.resumeCalls += 1;
    this.eventOrder.push("resume");
    this.state = "running";
  }

  async close(): Promise<void> {
    this.closeCalls += 1;
    this.state = "closed";
  }

  createGain(): FakeGainNode {
    return new FakeGainNode();
  }

  createOscillator(): FakeOscillatorNode {
    this.eventOrder.push("oscillator");
    const osc = new FakeOscillatorNode();
    this.oscillators.push(osc);
    return osc;
  }
}

const originalAudioContext: unknown = Reflect.get(globalThis, "AudioContext");

afterEach(() => {
  resetChimeAudioContext();
  FakeAudioContext.instances = [];
  if (originalAudioContext === undefined) {
    Reflect.deleteProperty(globalThis, "AudioContext");
  } else {
    Reflect.set(globalThis, "AudioContext", originalAudioContext);
  }
});

describe("chimes", () => {
  test("supports all 4 audible tones plus silent", () => {
    expect(CHIME_OPTIONS.map((o) => o.id)).toEqual(["bell", "chime", "bowl", "ping", "silent"]);
    expect(isChimeId("bell")).toBe(true);
    expect(isChimeId("chime")).toBe(true);
    expect(isChimeId("bowl")).toBe(true);
    expect(isChimeId("ping")).toBe(true);
    expect(isChimeId("silent")).toBe(true);
    expect(isChimeId("gong")).toBe(false);
  });

  test("persists and migrates stored chime ids", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
    };

    expect(getStoredChimeId(storage)).toBe("chime");
    setStoredChimeId("bowl", storage);
    expect(getStoredChimeId(storage)).toBe("bowl");
    expect(map.get(CHIME_STORAGE_KEY)).toBe("bowl");
    expect(map.get(LEGACY_CHIME_KEY)).toBe("on");

    setStoredChimeId("silent", storage);
    expect(map.get(LEGACY_CHIME_KEY)).toBe("off");

    map.clear();
    map.set(LEGACY_CHIME_KEY, "off");
    expect(getStoredChimeId(storage)).toBe("silent");
    expect(map.get(CHIME_STORAGE_KEY)).toBe("silent");
  });

  test("caches AudioContext, resumes before scheduling, and recreates only when closed", async () => {
    Reflect.set(globalThis, "AudioContext", FakeAudioContext);

    await playCompletionChime("silent");
    expect(FakeAudioContext.instances).toHaveLength(0);

    await unlockChimeAudio();
    expect(FakeAudioContext.instances).toHaveLength(1);
    const first = FakeAudioContext.instances[0];
    expect(first?.resumeCalls).toBe(1);
    expect(first?.state).toBe("running");

    await playCompletionChime("bowl");
    await playCompletionChime("bell");
    await playCompletionChime("ping");
    await playCompletionChime("chime");

    // Reuses the same cached AudioContext and never closes it after playback
    expect(FakeAudioContext.instances).toHaveLength(1);
    expect(first?.closeCalls).toBe(0);
    expect(first?.oscillators.length).toBe(4 + 3 + 1 + 2);
    expect(first?.oscillators.every((o) => o.started && o.stopped)).toBe(true);

    // If the cached context becomes closed, it is recreated and resumed before scheduling
    if (first) {
      first.state = "closed";
    }
    await playCompletionChime("ping");
    expect(FakeAudioContext.instances).toHaveLength(2);
    const second = FakeAudioContext.instances[1];
    expect(second?.resumeCalls).toBe(1);
    expect(second?.eventOrder[0]).toBe("resume");
    expect(second?.eventOrder[1]).toBe("oscillator");
  });
});
