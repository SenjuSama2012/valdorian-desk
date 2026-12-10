import { afterEach, describe, expect, test } from "bun:test";
import {
  _isClipboardClearPendingForTests,
  _resetClipboardGuardForTests,
  clearSecretClipboardNow,
  copySecretWithAutoClear,
} from "./clipboardGuard";

afterEach(() => {
  _resetClipboardGuardForTests();
});

describe("clipboardGuard", () => {
  test("copies secret and auto-clears after ttl even without a mounted component", async () => {
    const writes: string[] = [];
    const writer = {
      writeText: async (text: string) => {
        writes.push(text);
      },
    };
    const res = await copySecretWithAutoClear("VALD-SECRET-12345", 25, {
      writer,
      now: () => 1000,
    });
    expect(res.ok).toBe(true);
    expect(res.expiresAtMs).toBe(1025);
    expect(writes).toEqual(["VALD-SECRET-12345"]);

    await new Promise((r) => setTimeout(r, 45));
    expect(writes).toEqual(["VALD-SECRET-12345", ""]);
  });

  test("surfaces clipboard write rejection cleanly without claiming copied", async () => {
    const sampleHomePath = ["", "home", "alice", ".config"].join("/");
    const writer = {
      writeText: async () => {
        throw new Error(`Permission denied for ${sampleHomePath}`);
      },
    };
    const res = await copySecretWithAutoClear("secret", 1000, { writer });
    expect(res.ok).toBe(false);
    expect(res.expiresAtMs).toBe(0);
    expect(res.error).toContain("<HOME>");
  });

  test("sets pendingClear when auto-clear fails (e.g. unfocused window) and clears on clearSecretClipboardNow", async () => {
    let failNext = false;
    const writes: string[] = [];
    const writer = {
      writeText: async (text: string) => {
        if (failNext) {
          throw new Error("NotAllowedError");
        }
        writes.push(text);
      },
    };
    const res = await copySecretWithAutoClear("secret-1", 15, { writer });
    expect(res.ok).toBe(true);
    failNext = true;
    await new Promise((r) => setTimeout(r, 35));
    expect(_isClipboardClearPendingForTests()).toBe(true);

    failNext = false;
    await clearSecretClipboardNow(writer);
    expect(_isClipboardClearPendingForTests()).toBe(false);
    expect(writes).toEqual(["secret-1", ""]);
  });
});
