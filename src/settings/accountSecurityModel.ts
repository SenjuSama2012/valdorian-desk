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

export function buildSyncServerDockerSnippet(): string {
  return [
    "# 1. Clone or copy sync-server/deploy from Valdorian Desk on your server/homelab",
    "cd sync-server/deploy",
    "# 2. Generate strong secrets (keep them out of shell history)",
    "umask 077 && printf 'JWT_SECRET=%s\\nBOOTSTRAP_TOKEN=%s\\n' \"$(openssl rand -hex 32)\" \"$(openssl rand -hex 24)\" > .env",
    "# 3. Start the hardened valdorian-sync container (listens on port 8787)",
    "docker compose up -d",
  ].join("\n");
}

export function buildSyncServerHermesPrompt(): string {
  return [
    "Deploy the standalone `valdorian-sync` server on this host so my Valdorian Desk devices can sync end-to-end encrypted data:",
    "1. Use `sync-server/deploy/compose.yml` (Docker) or `sync-server/deploy/valdorian-sync.service` (systemd on Linux/Proxmox LXC) from the Valdorian Desk repository.",
    "2. Generate a strong random `JWT_SECRET` (64 hex chars) and one-time `BOOTSTRAP_TOKEN` (48 hex chars) inside a `chmod 600` env file (do NOT print `JWT_SECRET` in chat).",
    "3. Start the service on port 8787 (behind HTTPS/Caddy or over our private mesh VPN) and confirm `GET /health` returns 200.",
    "4. Reply with ONLY: (a) a fenced ```text code block containing the exact Sync Server URL by itself so I can one-click copy it, (b) a one-line reminder telling me to paste that URL into Valdorian Desk -> Settings -> Account & Security -> Sync Server URL, and (c) how to safely read the one-time `BOOTSTRAP_TOKEN` for registering the owner account.",
  ].join("\n");
}

export function buildHermesApiKeyPrompt(): string {
  return [
    "I am connecting Valdorian Desk to your Hermes gateway API (port 8642).",
    "Tell me the exact gateway URL (e.g. `http://<host>:8642`) in a fenced ```text code block, and tell me the one-line command to read my `API_SERVER_KEY` from `~/.hermes/.env` on your host without printing the key in chat.",
  ].join("\n");
}
