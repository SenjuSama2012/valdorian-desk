import type { SyncHost } from "../slices";
import type { PreviewState } from "./state";

export function createPreviewSyncHost(state: PreviewState): SyncHost {
  let previewOnboardingCompleted = true;

  return {
    async authGetStatus() {
      return {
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
    },
    async authRegister() {
      throw new Error("Sync Account registration requires the desktop app.");
    },
    async authLogin() {
      throw new Error("Sync Account sign-in requires the desktop app.");
    },
    async authVerifyTotp() {
      throw new Error("2FA verification requires the desktop app.");
    },
    async authLogout() {
      state.bus.emit("auth-updated", undefined);
    },
    async authTotpBegin() {
      throw new Error("2FA setup requires the desktop app.");
    },
    async authTotpConfirm() {
      throw new Error("2FA setup requires the desktop app.");
    },
    async authTotpDisable() {
      throw new Error("2FA management requires the desktop app.");
    },
    async authListDevices() {
      return [];
    },
    async authRevokeDevice() {
      throw new Error("Device management requires the desktop app.");
    },
    async authCreateInvite() {
      throw new Error("Creating invites requires the desktop app.");
    },
    async localLockEnable() {
      throw new Error("Local App Lock requires the desktop app.");
    },
    async localLockChangePassphrase() {
      throw new Error("Local App Lock requires the desktop app.");
    },
    async localLockUpdateTimeout() {
      throw new Error("Local App Lock requires the desktop app.");
    },
    async localLockDisable() {
      throw new Error("Local App Lock requires the desktop app.");
    },
    async localLockLockNow() {
      throw new Error("Local App Lock requires the desktop app.");
    },
    async localLockUnlock() {
      state.bus.emit("auth-updated", undefined);
      return { unlocked: true, attempts_remaining: 5, cooldown_secs_remaining: 0 };
    },
    async syncGetStatus() {
      return {
        enabled: false,
        key_loaded: false,
        server_key_check_initialized: null,
        syncing: false,
        last_synced_at: null,
        pending_outbox_count: 0,
        last_error: null,
        account_bytes: null,
        quota_bytes: null,
        held_entity_types: [],
        held_notice: null,
        quarantined_count: 0,
        quarantined_notice: null,
        deferred_count: 0,
        deferred_notice: null,
      };
    },
    async syncGenerateRecoveryKey() {
      throw new Error("E2EE Sync requires the desktop app.");
    },
    async syncImportRecoveryKey() {
      throw new Error("E2EE Sync requires the desktop app.");
    },
    async syncNow() {
      throw new Error("E2EE Sync requires the desktop app.");
    },
    async onboardingGetState() {
      return {
        completed: previewOnboardingCompleted,
        completed_at: previewOnboardingCompleted ? state.nowStamp() : null,
        local_hermes_detected: false,
      };
    },
    async onboardingComplete() {
      previewOnboardingCompleted = true;
      state.bus.emit("onboarding-updated", undefined);
      return { completed: true, completed_at: state.nowStamp(), local_hermes_detected: false };
    },
    async onboardingReset() {
      previewOnboardingCompleted = false;
      state.bus.emit("onboarding-updated", undefined);
      return { completed: false, completed_at: null, local_hermes_detected: false };
    },
  };
}
