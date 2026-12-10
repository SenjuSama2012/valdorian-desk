import type { SyncStatusDto } from "../desk/types";

export const IDLE_TIMEOUT_OPTIONS: ReadonlyArray<{ label: string; secs: number }> = [
  { label: "Never", secs: 0 },
  { label: "5 minutes", secs: 300 },
  { label: "15 minutes", secs: 900 },
  { label: "30 minutes", secs: 1800 },
];

export function isLocalHttpCandidate(rawUrl: string): boolean {
  const trimmed = rawUrl.trim().toLowerCase();
  return trimmed.startsWith("http://");
}

export function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function quotaPercent(accountBytes: number | null, quotaBytes: number | null): number {
  if (accountBytes === null || quotaBytes === null || quotaBytes <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((accountBytes / quotaBytes) * 100)));
}

export function syncStatusLabel(status: SyncStatusDto | null, signedIn: boolean): string {
  if (!signedIn) return "Local-Only Mode";
  if (!status) return "Checking sync…";
  if (status.syncing) return "Syncing…";
  if (!status.key_loaded) return "Recovery Key Required";
  if (status.last_error) return `Offline — ${status.pending_outbox_count} queued`;
  if (status.pending_outbox_count > 0) return `${status.pending_outbox_count} changes pending`;
  return "Synced";
}

export function looksLikeRecoveryKey(input: string): boolean {
  const stripped = input
    .trim()
    .toUpperCase()
    .replace(/^VALD[\s-]/, "")
    .replace(/[\s-]/g, "");
  return stripped.length === 53 && /^[0-9A-Z]+$/.test(stripped);
}

export function shouldTriggerIdleLock(params: {
  localLockEnabled: boolean;
  isLocked: boolean;
  idleTimeoutSecs: number;
  lastActivityMs: number;
  nowMs: number;
}): boolean {
  if (!params.localLockEnabled || params.isLocked || params.idleTimeoutSecs <= 0) {
    return false;
  }
  return params.nowMs - params.lastActivityMs >= params.idleTimeoutSecs * 1000;
}

export function formatEpochSeconds(epochSecs: number): string {
  if (!Number.isFinite(epochSecs) || epochSecs <= 0) return "—";
  return new Date(epochSecs * 1000).toLocaleString();
}
