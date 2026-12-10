import { describe, expect, test } from "bun:test";
import { matchesSpotCheckGroup, pickSpotCheckGroupIndex } from "@/onboarding/onboardingModel";
import { looksLikeRecoveryKey } from "@/settings/accountSecurityModel";
import { splitRecoveryKeyGroups } from "./SyncRecoveryFlow";
import { computeRemainingSeconds } from "./usePairingCountdown";

const SAMPLE_KEY =
  "VALD-ABCDE-FGHIJ-KLMNP-QRSTV-WXYZ2-34567-89ABC-DEFGH-JKLMN-PQRST-XYZ";

describe("SyncRecoveryFlow & usePairingCountdown helpers", () => {
  test("splitRecoveryKeyGroups preserves all 11 groups (10x5 + 1x3 checksum = 53 chars)", () => {
    const groups = splitRecoveryKeyGroups(SAMPLE_KEY);
    expect(groups).toHaveLength(11);
    expect(groups[0]).toBe("ABCDE");
    expect(groups[9]).toBe("PQRST");
    expect(groups[10]).toBe("XYZ");
    expect(groups.join("").length).toBe(53);
  });

  test("looksLikeRecoveryKey accepts valid 53-char key and rejects truncated/invalid keys", () => {
    expect(looksLikeRecoveryKey(SAMPLE_KEY)).toBe(true);
    expect(looksLikeRecoveryKey("VALD-SHORT")).toBe(false);
    // Truncated 10-group key (missing 3-char checksum tail) must be rejected
    expect(
      looksLikeRecoveryKey(
        "VALD-ABCDE-FGHIJ-KLMNP-QRSTV-WXYZ2-34567-89ABC-DEFGH-JKLMN-PQRST",
      ),
    ).toBe(false);
  });

  test("spot-check picks unbiased index in 1..=10 and verifies matching group", () => {
    for (let i = 0; i < 30; i += 1) {
      const idx = pickSpotCheckGroupIndex();
      expect(idx).toBeGreaterThanOrEqual(1);
      expect(idx).toBeLessThanOrEqual(10);
    }
    expect(matchesSpotCheckGroup(SAMPLE_KEY, 1, "abcde")).toBe(true);
    expect(matchesSpotCheckGroup(SAMPLE_KEY, 1, "WRONG")).toBe(false);
  });

  test("computeRemainingSeconds uses wall-clock delta and clamps to 0", () => {
    expect(computeRemainingSeconds(10_000, 4_500)).toBe(6);
    expect(computeRemainingSeconds(10_000, 10_000)).toBe(0);
    expect(computeRemainingSeconds(10_000, 12_000)).toBe(0);
    expect(computeRemainingSeconds(null, 5_000)).toBe(0);
  });
});
