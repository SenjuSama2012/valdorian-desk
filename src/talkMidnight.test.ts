import { describe, expect, test } from "bun:test";

import {
  TALK_MIDNIGHT_KEY,
  localDateLabel,
  localMidnightPassed,
  offsetEastSeconds,
  readTalkMidnight,
  talkDividerContent,
  talkMidnightChoice,
  writeTalkMidnight,
  type TalkMidnightStore,
} from "./talkMidnight";

function memoryStore(): TalkMidnightStore & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem(key) {
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      values.set(key, value);
    },
  };
}

describe("talk midnight opt-in", () => {
  test("the setting is off until the desk stores on", () => {
    const storage = memoryStore();
    expect(readTalkMidnight(storage)).toBe(false);
    expect(talkMidnightChoice(storage, 360)).toEqual({
      optIn: false,
      offsetEastSeconds: -21_600,
    });
    writeTalkMidnight(storage, true);
    expect(storage.values.get(TALK_MIDNIGHT_KEY)).toBe("on");
    expect(readTalkMidnight(storage)).toBe(true);
    writeTalkMidnight(storage, false);
    expect(readTalkMidnight(storage)).toBe(false);
  });

  test("only the exact on token opts in", () => {
    const storage = memoryStore();
    storage.setItem(TALK_MIDNIGHT_KEY, "true");
    expect(readTalkMidnight(storage)).toBe(false);
  });

  test("a javascript timezone offset becomes seconds east of UTC", () => {
    expect(offsetEastSeconds(360)).toBe(-21_600);
    expect(offsetEastSeconds(-840)).toBe(50_400);
    expect(offsetEastSeconds(0)).toBe(0);
    expect(offsetEastSeconds(Number.NaN)).toBe(0);
  });

  test("local midnight passes while the UTC date stays 2026-12-08", () => {
    const anchor = 1_796_700_600;
    const now = 1_796_709_600;
    const central = -21_600;
    expect(Math.floor(anchor / 86_400)).toBe(Math.floor(now / 86_400));
    expect(localMidnightPassed(anchor, now, central)).toBe(true);
    expect(localDateLabel(anchor, central)).toBe("2026-12-07");
    expect(localDateLabel(now, central)).toBe("2026-12-08");
    expect(
      talkDividerContent(
        [{ role: "user", content: "Earlier", createdAt: "2026-12-08T03:30:00.000Z" }],
        "calendar",
        true,
        now,
        central,
      ),
    ).toBe("2026-12-08");
  });

  test("a UTC date change inside one local day does not divide", () => {
    const anchor = 1_796_673_600;
    const now = 1_796_695_200;
    const lineIslands = 50_400;
    expect(Math.floor(anchor / 86_400)).not.toBe(Math.floor(now / 86_400));
    expect(localMidnightPassed(anchor, now, lineIslands)).toBe(false);
    expect(localDateLabel(anchor, lineIslands)).toBe("2026-12-08");
    expect(
      talkDividerContent(
        [{ role: "user", content: "Earlier", createdAt: "2026-12-07T20:00:00.000Z" }],
        "calendar",
        true,
        now,
        lineIslands,
      ),
    ).toBe(null);
  });

  test("the boundary is the local midnight instant, and opting out writes nothing", () => {
    expect(localMidnightPassed(1_796_700_600, 1_796_709_599, -21_600)).toBe(false);
    expect(localMidnightPassed(1_796_700_600, 1_796_709_600, -21_600)).toBe(true);
    expect(localMidnightPassed(1_796_709_600, 1_796_700_600, -21_600)).toBe(false);
    expect(
      talkDividerContent(
        [{ role: "user", content: "Earlier", createdAt: "2026-12-07T15:00:00.000Z" }],
        "calendar",
        false,
        1_796_742_000,
        0,
      ),
    ).toBe(null);
    expect(
      talkDividerContent(
        [{ role: "system", content: "2026-12-08", createdAt: "2026-12-07T21:30:00.000Z" }],
        "calendar",
        true,
        1_796_709_600,
        -21_600,
      ),
    ).toBe(null);
  });
});
