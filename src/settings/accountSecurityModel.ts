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
  if (status.held_notice && status.held_notice.trim().length > 0) {
    return "Partially Synced (Server Update Needed)";
  }
  if (status.pending_outbox_count > 0) return `${status.pending_outbox_count} changes pending`;
  const deferredCount = status.deferred_count ?? 0;
  if (deferredCount > 0) return `Synced (${deferredCount} waiting)`;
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

export function buildSyncServerDockerSnippet(): string {
  return [
    "# Prerequisite: Docker installed (Docker Desktop or Linux docker compose)",
    "git clone https://github.com/SenjuSama2012/valdorian-desk.git",
    "cd valdorian-desk/sync-server/deploy",
    "docker compose up -d",
    "# Read your auto-generated one-time owner bootstrap token:",
    "docker compose exec valdorian-sync cat /data/bootstrap.token",
  ].join("\n");
}

export function buildSyncServerHermesPrompt(): string {
  return [
    "Deploy valdorian-sync from `https://github.com/SenjuSama2012/valdorian-desk.git` so this Valdorian Desk can sync. You are the machine that should run it. Do not build the desktop app.",
    "",
    "If `docker compose` works, use `sync-server/deploy/compose.yml` and leave open signup false. The file publishes `127.0.0.1:8742` so a server on this same machine is not exposed. If this Desk is on this same machine, keep that and the URL is `http://127.0.0.1:8742`. If this Desk is somewhere else, that loopback URL is wrong. Change only the published address to one address this Desk can already reach, set `VALDORIAN_TRUST_PROXY=false`, and use `http://that-address:8742`. If an HTTPS proxy is already serving this host, keep the app on loopback, set trust-proxy true, and return that HTTPS URL. Do not install a VPN or a reverse proxy. Do not listen on every interface. If Docker is missing and this is Linux, the systemd unit is the fallback, and say you used it. If neither can run, stop and say what is missing.",
    "",
    "Keep the data volume the compose file defines. Do not print `jwt.secret`, `totp.key`, or `bootstrap.token`.",
    "",
    "Prove `GET /health` on the same URL this Desk will paste. If that fails, say so and do not invent a URL. If it passes, reply with that URL alone in a text fence, one line telling me to paste it into Settings, Account and Security, Sync Server URL, and to check Allow plain http when the URL is http, plus the one command I run myself to read `bootstrap.token`.",
  ].join("\n");
}

export function buildHermesApiKeyPrompt(): string {
  return [
    "I am connecting Valdorian Desk to your Hermes gateway API (port 8642).",
    "Tell me the exact gateway URL (e.g. `http://<host>:8642`) in a fenced ```text code block, and tell me the one-line command to read my `API_SERVER_KEY` from `~/.hermes/.env` on your host without printing the key in chat.",
  ].join("\n");
}
