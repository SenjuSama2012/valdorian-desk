import type { AuthStatusDto, OnboardingStateDto, SyncStatusDto } from "../desk/types";

export type RootRenderGate = "loading" | "error" | "locked" | "onboarding" | "shell";

export function resolveRootRenderGate(params: {
  authLoaded: boolean;
  bootError: string | null;
  auth: AuthStatusDto | null;
  onboardingLoaded: boolean;
  onboarding: OnboardingStateDto | null;
}): RootRenderGate {
  if (params.bootError) return "error";
  if (!params.authLoaded || !params.auth) return "loading";
  if (params.auth.is_locked) return "locked";
  if (!params.onboardingLoaded || !params.onboarding) return "loading";
  if (!params.onboarding.completed) return "onboarding";
  return "shell";
}

export type OnboardingStep = 1 | 2 | 3 | 4;

export function nextStepAfterAccount(signedIn: boolean): OnboardingStep {
  return signedIn ? 2 : 3;
}

export type RecoveryKeyBranch =
  | "active_ceremony"
  | "already_loaded"
  | "generate"
  | "import"
  | "offline_error";

export function resolveRecoveryKeyBranch(params: {
  hasActiveCeremony: boolean;
  syncStatus: SyncStatusDto | null;
}): RecoveryKeyBranch {
  if (params.hasActiveCeremony) return "active_ceremony";
  if (!params.syncStatus) return "offline_error";
  if (params.syncStatus.key_loaded) return "already_loaded";
  if (params.syncStatus.server_key_check_initialized === false) return "generate";
  if (params.syncStatus.server_key_check_initialized === true) return "import";
  return "offline_error";
}

/**
 * Picks an unbiased random 1-based group index (`1..=10`) using `crypto.getRandomValues`
 * with rejection sampling (`byte < 250` -> `(byte % 10) + 1`).
 */
export function pickSpotCheckGroupIndex(): number {
  const buf = new Uint8Array(1);
  for (let i = 0; i < 64; i += 1) {
    crypto.getRandomValues(buf);
    const val = buf[0] ?? 0;
    if (val < 250) {
      return (val % 10) + 1;
    }
  }
  return 1;
}

/** Extracts the Nth 1-based 5-char Crockford group (`1..=10`) from `VALD-XXXXX-...`. */
export function extractRecoveryKeyGroup(formattedKey: string, groupIndex1Based: number): string {
  const parts = formattedKey
    .trim()
    .toUpperCase()
    .replace(/^VALD-/, "")
    .split("-");
  return parts[groupIndex1Based - 1] ?? "";
}

export function matchesSpotCheckGroup(
  formattedKey: string,
  groupIndex1Based: number,
  userInput: string,
): boolean {
  const expected = extractRecoveryKeyGroup(formattedKey, groupIndex1Based);
  if (!expected) return false;
  const normalized = userInput.trim().toUpperCase().replace(/[^0-9A-Z]/g, "");
  return normalized === expected;
}
