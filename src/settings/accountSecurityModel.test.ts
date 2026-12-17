import { describe, expect, test } from "bun:test";
import type { SyncStatusDto } from "../desk/types";
import {
  buildHermesApiKeyPrompt,
  buildSyncServerDockerSnippet,
  buildSyncServerHermesPrompt,
  formatBytes,
  formatEpochSeconds,
  isLocalHttpCandidate,
  looksLikeRecoveryKey,
  quotaPercent,
  shouldTriggerIdleLock,
  syncStatusLabel,
} from "./accountSecurityModel";

describe("accountSecurityModel", () => {
  test("detects local HTTP candidates", () => {
    expect(isLocalHttpCandidate("http://127.0.0.1:8787")).toBe(true);
    expect(isLocalHttpCandidate("HTTP://sync.example.invalid")).toBe(true);
    expect(isLocalHttpCandidate("https://sync.example.invalid")).toBe(false);
    expect(isLocalHttpCandidate("")).toBe(false);
  });

  test("formats byte sizes and computes clamped quota percentages", () => {
    expect(formatBytes(null)).toBe("—");
    expect(formatBytes(-5)).toBe("—");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");

    expect(quotaPercent(null, 100)).toBe(0);
    expect(quotaPercent(50, 0)).toBe(0);
    expect(quotaPercent(50, 200)).toBe(25);
    expect(quotaPercent(500, 200)).toBe(100);
  });

  test("derives human-readable sync status labels", () => {
    const base: SyncStatusDto = {
      enabled: true,
      key_loaded: true,
      server_key_check_initialized: true,
      syncing: false,
      last_synced_at: null,
      pending_outbox_count: 0,
      last_error: null,
      account_bytes: 0,
      quota_bytes: 1000,
    };

    expect(syncStatusLabel(base, false)).toBe("Local-Only Mode");
    expect(syncStatusLabel(null, true)).toBe("Checking sync…");
    expect(syncStatusLabel({ ...base, syncing: true }, true)).toBe("Syncing…");
    expect(syncStatusLabel({ ...base, key_loaded: false }, true)).toBe("Recovery Key Required");
    expect(syncStatusLabel({ ...base, last_error: "timeout", pending_outbox_count: 3 }, true)).toBe(
      "Offline — 3 queued",
    );
    expect(syncStatusLabel({ ...base, pending_outbox_count: 2 }, true)).toBe("2 changes pending");
    expect(
      syncStatusLabel(
        {
          ...base,
          pending_outbox_count: 2,
          held_entity_types: ["board_assignee"],
          held_notice: "Assignees are saved on this computer.",
        },
        true,
      ),
    ).toBe("Partially Synced (Server Update Needed)");
    expect(
      syncStatusLabel(
        {
          ...base,
          deferred_count: 14,
          deferred_notice: "14 synced changes are waiting for parent records to arrive.",
        },
        true,
      ),
    ).toBe("Synced (14 waiting)");
    expect(syncStatusLabel(base, true)).toBe("Synced");
  });

  test("validates Crockford recovery key shape", () => {
    const valid = "VALD-01234-56789-ABCDE-FGHJK-MNPQR-STVWX-YZ012-34567-89ABC-DEFGH-JKL";
    expect(looksLikeRecoveryKey(valid)).toBe(true);
    expect(looksLikeRecoveryKey("not-a-key")).toBe(false);
  });

  test("evaluates wall-clock idle auto-lock trigger", () => {
    expect(
      shouldTriggerIdleLock({
        localLockEnabled: false,
        isLocked: false,
        idleTimeoutSecs: 300,
        lastActivityMs: 0,
        nowMs: 400_000,
      }),
    ).toBe(false);

    expect(
      shouldTriggerIdleLock({
        localLockEnabled: true,
        isLocked: true,
        idleTimeoutSecs: 300,
        lastActivityMs: 0,
        nowMs: 400_000,
      }),
    ).toBe(false);

    expect(
      shouldTriggerIdleLock({
        localLockEnabled: true,
        isLocked: false,
        idleTimeoutSecs: 0,
        lastActivityMs: 0,
        nowMs: 400_000,
      }),
    ).toBe(false);

    expect(
      shouldTriggerIdleLock({
        localLockEnabled: true,
        isLocked: false,
        idleTimeoutSecs: 300,
        lastActivityMs: 100_000,
        nowMs: 399_999,
      }),
    ).toBe(false);

    expect(
      shouldTriggerIdleLock({
        localLockEnabled: true,
        isLocked: false,
        idleTimeoutSecs: 300,
        lastActivityMs: 100_000,
        nowMs: 400_000,
      }),
    ).toBe(true);
  });

  test("formats epoch seconds safely", () => {
    expect(formatEpochSeconds(0)).toBe("—");
    expect(formatEpochSeconds(-10)).toBe("—");
    expect(formatEpochSeconds(1_700_000_000).length).toBeGreaterThan(4);
  });

  test("builds safe Sync Server deploy snippet and Hermes prompt without secrets", () => {
    const snippet = buildSyncServerDockerSnippet();
    expect(snippet).toContain("git clone https://github.com/SenjuSama2012/valdorian-desk.git");
    expect(snippet).toContain("docker compose up -d");
    expect(snippet).toContain("bootstrap.token");

    const prompt = buildSyncServerHermesPrompt();
    expect(prompt).toContain("valdorian-sync");
    expect(prompt).toContain("Do not build the desktop app");
    expect(prompt).toContain("VALDORIAN_TRUST_PROXY=false");
    expect(prompt).toContain("Do not install a VPN or a reverse proxy");
    expect(prompt).toContain("Do not print `jwt.secret`, `totp.key`, or `bootstrap.token`");
    expect(prompt).toContain("Prove `GET /health` on the same URL this Desk will paste");

    const apiKeyPrompt = buildHermesApiKeyPrompt();
    expect(apiKeyPrompt).toContain("API_SERVER_KEY");
    expect(apiKeyPrompt).toContain("without printing the key in chat");
  });
});
