import { describe, expect, test } from "bun:test";
import type { SyncStatusDto } from "@/desk";
import {
  resolveDeferredCount,
  resolveDeferredNotice,
  resolveSyncPulseState,
  syncBadgeText,
} from "./SyncWidget";

const baseSynced: SyncStatusDto = {
  enabled: true,
  key_loaded: true,
  server_key_check_initialized: true,
  syncing: false,
  last_synced_at: "2026-12-16T18:00:00Z",
  pending_outbox_count: 0,
  last_error: null,
  account_bytes: 1024,
  quota_bytes: 1024 * 1024,
  held_entity_types: [],
  held_notice: null,
  quarantined_count: 0,
  quarantined_notice: null,
  deferred_count: 0,
  deferred_notice: null,
};

describe("SyncWidget deferred status helpers", () => {
  test("reports clean Synced and synced pulse when deferred_count is 0", () => {
    expect(resolveDeferredCount(baseSynced)).toBe(0);
    expect(resolveDeferredNotice(baseSynced)).toBeNull();
    expect(resolveSyncPulseState(baseSynced, false)).toBe("synced");
    expect(syncBadgeText(baseSynced)).toBe("Synced");
  });

  test("reports amber held pulse and waiting count when deferred_count > 0", () => {
    const waiting: SyncStatusDto = {
      ...baseSynced,
      deferred_count: 14,
      deferred_notice: "14 synced changes are waiting for parent records to arrive.",
    };
    expect(resolveDeferredCount(waiting)).toBe(14);
    expect(resolveDeferredNotice(waiting)).toBe(
      "14 synced changes are waiting for parent records to arrive.",
    );
    expect(resolveSyncPulseState(waiting, false)).toBe("held");
    expect(syncBadgeText(waiting)).toBe("Synced (14 waiting)");
  });

  test("suppresses deferred count and notice when last_error is present", () => {
    const errored: SyncStatusDto = {
      ...baseSynced,
      last_error: "Network timeout",
      deferred_count: 5,
      deferred_notice: "5 synced changes are waiting for parent records to arrive.",
    };
    expect(resolveDeferredCount(errored)).toBe(0);
    expect(resolveDeferredNotice(errored)).toBeNull();
    expect(resolveSyncPulseState(errored, false)).toBe("error");
    expect(syncBadgeText(errored)).toBe("Sync Error");
  });
});
