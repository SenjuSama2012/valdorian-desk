import { describe, expect, test } from "bun:test";
import type { AuthStatusDto, OnboardingStateDto, SyncStatusDto } from "../desk/types";
import {
  extractRecoveryKeyGroup,
  matchesSpotCheckGroup,
  nextStepAfterAccount,
  pickSpotCheckGroupIndex,
  resolveRecoveryKeyBranch,
  resolveRootRenderGate,
} from "./onboardingModel";

const unlockedAuth: AuthStatusDto = {
  signed_in: false,
  needs_reauth: false,
  server_url: "",
  account_id: "",
  username: "",
  is_owner: false,
  totp_enabled: false,
  device_id: "",
  device_name: "",
  using_local_http: false,
  keychain_available: true,
  local_lock_enabled: false,
  local_lock_timeout_secs: 0,
  is_locked: false,
};

const incompleteOnboarding: OnboardingStateDto = {
  completed: false,
  completed_at: null,
  local_hermes_detected: false,
};

const baseSync: SyncStatusDto = {
  enabled: true,
  key_loaded: false,
  server_key_check_initialized: false,
  syncing: false,
  last_synced_at: null,
  pending_outbox_count: 0,
  last_error: null,
  account_bytes: 0,
  quota_bytes: 1000,
};

describe("onboardingModel", () => {
  test("enforces Locked > Onboarding > Shell root render gate precedence", () => {
    expect(
      resolveRootRenderGate({
        authLoaded: false,
        bootError: null,
        auth: null,
        onboardingLoaded: false,
        onboarding: null,
      }),
    ).toBe("loading");

    expect(
      resolveRootRenderGate({
        authLoaded: true,
        bootError: null,
        auth: { ...unlockedAuth, is_locked: true },
        onboardingLoaded: false,
        onboarding: null,
      }),
    ).toBe("locked");

    expect(
      resolveRootRenderGate({
        authLoaded: true,
        bootError: null,
        auth: unlockedAuth,
        onboardingLoaded: true,
        onboarding: incompleteOnboarding,
      }),
    ).toBe("onboarding");

    expect(
      resolveRootRenderGate({
        authLoaded: true,
        bootError: null,
        auth: unlockedAuth,
        onboardingLoaded: true,
        onboarding: { ...incompleteOnboarding, completed: true },
      }),
    ).toBe("shell");
  });

  test("routes step 1 -> step 2 when signed in, or step 3 when local-only", () => {
    expect(nextStepAfterAccount(true)).toBe(2);
    expect(nextStepAfterAccount(false)).toBe(3);
  });

  test("resolves recovery key branch accurately", () => {
    expect(resolveRecoveryKeyBranch({ hasActiveCeremony: true, syncStatus: null })).toBe(
      "active_ceremony",
    );
    expect(resolveRecoveryKeyBranch({ hasActiveCeremony: false, syncStatus: null })).toBe(
      "offline_error",
    );
    expect(
      resolveRecoveryKeyBranch({
        hasActiveCeremony: false,
        syncStatus: { ...baseSync, key_loaded: true },
      }),
    ).toBe("already_loaded");
    expect(
      resolveRecoveryKeyBranch({
        hasActiveCeremony: false,
        syncStatus: { ...baseSync, server_key_check_initialized: false },
      }),
    ).toBe("generate");
    expect(
      resolveRecoveryKeyBranch({
        hasActiveCeremony: false,
        syncStatus: { ...baseSync, server_key_check_initialized: true },
      }),
    ).toBe("import");
    expect(
      resolveRecoveryKeyBranch({
        hasActiveCeremony: false,
        syncStatus: { ...baseSync, server_key_check_initialized: null },
      }),
    ).toBe("offline_error");
  });

  test("picks spot-check group in 1..=10 and verifies Crockford group matches", () => {
    for (let i = 0; i < 30; i += 1) {
      const idx = pickSpotCheckGroupIndex();
      expect(idx).toBeGreaterThanOrEqual(1);
      expect(idx).toBeLessThanOrEqual(10);
    }

    const key = "VALD-AAAAA-BBBBB-CCCCC-DDDDD-EEEEE-FFFFF-GGGGG-HHHHH-JJJJJ-KKKKK-MMM";
    expect(extractRecoveryKeyGroup(key, 1)).toBe("AAAAA");
    expect(extractRecoveryKeyGroup(key, 4)).toBe("DDDDD");
    expect(extractRecoveryKeyGroup(key, 10)).toBe("KKKKK");

    expect(matchesSpotCheckGroup(key, 4, "ddddd")).toBe(true);
    expect(matchesSpotCheckGroup(key, 4, " DD-DDD ")).toBe(true);
    expect(matchesSpotCheckGroup(key, 4, "EEEEE")).toBe(false);
  });
});
