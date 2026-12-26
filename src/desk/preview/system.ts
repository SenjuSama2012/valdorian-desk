import type { SystemHost } from "../slices";
import type {
  CrashReportDto,
  ExternalTokenView,
  LinuxGraphicsMode,
  LinuxGraphicsModeStatusDto,
  McpAgentTokenInfo,
  McpAuditEntry,
  McpTrustTier,
  PendingMcpProposal,
  UpdateChannel,
  UpdateStatusInfo,
} from "../types";
import { hasControlChars, type PreviewState } from "./state";

const UPDATES_PREVIEW_ERROR = "Updates are only available in the desktop app.";
const PREVIEW_STABLE_URL =
  "https://github.com/SenjuSama2012/valdorian-desk/releases/latest/download/latest.json";
const PREVIEW_NIGHTLY_URL =
  "https://github.com/SenjuSama2012/valdorian-desk/releases/download/nightly/nightly.json";
const NETBIRD_RANGE_ERROR =
  "Mesh VPN bind address must be inside the RFC 6598 range (Tailscale / NetBird).";
const MAX_EXTERNAL_TOKENS = 64;
const MAX_EXTERNAL_LABEL_CHARS = 64;
const VALID_AUDIT_OUTCOMES: ReadonlySet<string> = new Set([
  "ok",
  "pending",
  "approved",
  "denied",
  "stale",
  "error",
]);
const DOCKED_SLOT_ALLOWLIST: ReadonlySet<string> = new Set([
  "lyceum-research",
  "library-calibre",
]);

function validatePreviewExternalLabel(raw: string): string {
  if (hasControlChars(raw)) {
    throw new Error("External token label cannot contain control characters or newlines.");
  }
  const trimmed = raw.trim();
  const len = Array.from(trimmed).length;
  if (len === 0 || len > MAX_EXTERNAL_LABEL_CHARS) {
    throw new Error(
      `External token label must be between 1 and ${MAX_EXTERNAL_LABEL_CHARS} characters.`,
    );
  }
  return trimmed;
}

function validatePreviewDockedExternalUrl(slot: string, rawUrl: string): string {
  if (!DOCKED_SLOT_ALLOWLIST.has(slot)) {
    throw new Error("Unsupported docked webview slot.");
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    throw new Error("URL must not be empty.");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Invalid URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http and https URLs are allowed.");
  }
  if (parsed.username.length > 0 || parsed.password.length > 0) {
    throw new Error("URLs with embedded credentials are not allowed.");
  }
  if (parsed.hostname.length === 0) {
    throw new Error("URL must include a host.");
  }
  return parsed.toString();
}

function previewNetbirdCgnat(text: string): boolean {
  const parts = text.split(".");
  if (parts.length !== 4) {
    return false;
  }
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^[0-9]{1,3}$/.test(part) || (part.length > 1 && part.startsWith("0"))) {
      return false;
    }
    const octet = Number(part);
    if (octet > 255) {
      return false;
    }
    octets.push(octet);
  }
  const first = octets[0];
  const second = octets[1];
  if (first === undefined || second === undefined) {
    return false;
  }
  return first === 100 && second >= 64 && second <= 127;
}

function previewNetbirdBind(value: string | null): string | null {
  if (value === null) {
    return null;
  }
  const text = value.trim();
  if (text.length === 0) {
    return null;
  }
  if (!previewNetbirdCgnat(text)) {
    throw new Error(NETBIRD_RANGE_ERROR);
  }
  return text;
}

export function createPreviewSystemHost(state: PreviewState): SystemHost {
  let mcpPort = 14210;
  let netbirdBindIp: string | null = null;
  let mcpGlobalTier: McpTrustTier = "standard";
  let mcpAllowVaultRead = false;
  let mcpAgentTokens: McpAgentTokenInfo[] = [];
  let mcpExternalTokens: ExternalTokenView[] = [];
  const previewPendingProposals: PendingMcpProposal[] = [];
  const previewAuditLog: McpAuditEntry[] = [
    {
      id: 3,
      tool_name: "patch_board_card",
      args_json: '{"id":1,"fields":["priority"]}',
      outcome: "ok",
      created_at: "2026-12-20T14:22:10Z",
      actor: "Agent #1",
    },
    {
      id: 2,
      tool_name: "delete_board_card",
      args_json: '{"id":4}',
      outcome: "denied",
      created_at: "2026-12-20T14:18:05Z",
      actor: "External: Claude Code",
    },
    {
      id: 1,
      tool_name: "add_board_card",
      args_json: '{"board_id":1,"column_id":1,"has_description":false}',
      outcome: "ok",
      created_at: "2026-12-20T14:10:00Z",
      actor: null,
    },
  ];
  let nextExternalTokenSeq = 1;
  let diagLogs: string[] = [];
  let previewLinuxGraphicsMode: LinuxGraphicsMode = "auto";
  let previewUpdateChannel: UpdateChannel = "stable";
  let previewPendingCrashReport: CrashReportDto | null = null;
  let previewCloseToTray = true;

  function buildUpdateStatus(): UpdateStatusInfo {
    return {
      version: "0.1.0-preview",
      default_url:
        previewUpdateChannel === "nightly" ? PREVIEW_NIGHTLY_URL : PREVIEW_STABLE_URL,
      appimage_path: null,
      rollback_available: false,
      channel: previewUpdateChannel,
      stable_url: PREVIEW_STABLE_URL,
      nightly_url: PREVIEW_NIGHTLY_URL,
      is_prerelease: previewUpdateChannel === "nightly",
      env_url_override: false,
    };
  }

  return {
    async updateStatus(): Promise<UpdateStatusInfo> {
      return buildUpdateStatus();
    },

    async setUpdateChannel(channel): Promise<UpdateStatusInfo> {
      previewUpdateChannel = channel === "nightly" ? "nightly" : "stable";
      return buildUpdateStatus();
    },

    async checkForUpdate() {
      throw new Error(UPDATES_PREVIEW_ERROR);
    },

    async installUpdate() {
      throw new Error(UPDATES_PREVIEW_ERROR);
    },

    async rollbackUpdate() {
      throw new Error(UPDATES_PREVIEW_ERROR);
    },

    async deskSettings() {
      return { mcp_port: mcpPort, netbird_bind_ip: netbirdBindIp };
    },

    async setDeskSettings(port, bind) {
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error("MCP port must be from 1 to 65535.");
      }
      const nextBind = previewNetbirdBind(bind);
      mcpPort = port;
      netbirdBindIp = nextBind;
      return { mcp_port: mcpPort, netbird_bind_ip: netbirdBindIp };
    },

    async rebindMcpListener() {},
    async detectMeshBindIps() {
      return [];
    },
    async connectLocalHermesMcp(port) {
      return `Preview mode: would connect local Hermes to http://127.0.0.1:${port}/mcp.`;
    },
    async readMcpTokenForCopy() {
      throw new Error("MCP token is only available in the desktop app.");
    },
    async createMcpPairingCode() {
      return { code: "482917", expires_in_secs: 300 };
    },

    async mcpTrustGetPolicy() {
      return {
        globalTier: mcpGlobalTier,
        allowVaultRead: mcpAllowVaultRead,
        agentTokens: mcpAgentTokens.map((entry) => ({ ...entry })),
        externalTokens: mcpExternalTokens.map((entry) => ({ ...entry })),
      };
    },

    async mcpTrustSetGlobalTier(tier) {
      mcpGlobalTier = tier;
      return {
        globalTier: mcpGlobalTier,
        allowVaultRead: mcpAllowVaultRead,
        agentTokens: mcpAgentTokens.map((entry) => ({ ...entry })),
        externalTokens: mcpExternalTokens.map((entry) => ({ ...entry })),
      };
    },

    async mcpTrustSetAllowVaultRead(enabled) {
      mcpAllowVaultRead = Boolean(enabled);
      return {
        globalTier: mcpGlobalTier,
        allowVaultRead: mcpAllowVaultRead,
        agentTokens: mcpAgentTokens.map((entry) => ({ ...entry })),
        externalTokens: mcpExternalTokens.map((entry) => ({ ...entry })),
      };
    },

    async mcpTrustCreateAgentToken(agentId, tier) {
      const exists = state.agents.some((a) => a.id === agentId);
      if (!exists) {
        throw new Error(`No agent with id ${agentId}`);
      }
      const createdAt = new Date().toISOString();
      mcpAgentTokens = [
        ...mcpAgentTokens.filter((entry) => entry.agentId !== agentId),
        { agentId, tier, createdAt },
      ];
      return {
        agentId,
        tier,
        token: `preview-mcp-token-${agentId}-${Date.now()}`,
      };
    },

    async mcpTrustRevokeAgentToken(agentId) {
      const before = mcpAgentTokens.length;
      mcpAgentTokens = mcpAgentTokens.filter((entry) => entry.agentId !== agentId);
      return mcpAgentTokens.length < before;
    },

    async mcpTrustCreateExternalToken(label, tier) {
      const cleanLabel = validatePreviewExternalLabel(label);
      if (mcpExternalTokens.length >= MAX_EXTERNAL_TOKENS) {
        throw new Error(`Maximum of ${MAX_EXTERNAL_TOKENS} external MCP tokens reached.`);
      }
      const resolvedTier: McpTrustTier = tier ?? "read_only";
      const seq = nextExternalTokenSeq++;
      const hexSeq = seq.toString(16).padStart(12, "0");
      const id = `00000000-0000-4000-8000-${hexSeq}`;
      const record: ExternalTokenView = {
        id,
        label: cleanLabel,
        tier: resolvedTier,
        createdAt: new Date().toISOString(),
      };
      mcpExternalTokens = [...mcpExternalTokens, record];
      const token = `previewext${seq.toString(16).padStart(54, "0")}`;
      return {
        token,
        record: { ...record },
      };
    },

    async mcpTrustRevokeExternalToken(id) {
      const before = mcpExternalTokens.length;
      mcpExternalTokens = mcpExternalTokens.filter((entry) => entry.id !== id);
      return mcpExternalTokens.length < before;
    },

    async listPendingMcpProposals() {
      const nowMs = Date.now();
      return previewPendingProposals
        .filter((entry) => {
          const expiresMs = Date.parse(entry.expiresAt);
          return !Number.isFinite(expiresMs) || expiresMs > nowMs;
        })
        .map((entry) => ({ ...entry }));
    },

    async listMcpAuditLog(options) {
      const rawLimit = options?.limit ?? 25;
      const limit = Math.min(100, Math.max(1, Math.trunc(rawLimit)));
      const beforeId = options?.beforeId ?? null;
      const outcome = options?.outcome ? options.outcome.trim() : null;
      if (outcome && !VALID_AUDIT_OUTCOMES.has(outcome)) {
        throw new Error(`Invalid MCP audit outcome filter: ${outcome}`);
      }
      const actor = options?.actor ? options.actor.trim() : null;

      return previewAuditLog
        .filter((entry) => {
          if (beforeId !== null && entry.id >= beforeId) {
            return false;
          }
          if (outcome && entry.outcome !== outcome) {
            return false;
          }
          if (actor === "__shared__") {
            return entry.actor === null;
          }
          if (actor && entry.actor !== actor) {
            return false;
          }
          return true;
        })
        .slice(0, limit)
        .map((entry) => ({ ...entry }));
    },

    async listMcpAuditActors() {
      const actors = new Set<string>();
      for (const entry of previewAuditLog) {
        if (entry.actor !== null && entry.actor.length > 0) {
          actors.add(entry.actor);
        }
      }
      return [...actors].sort().slice(0, 100);
    },

    async logFrontendError(level, source, message, stack) {
      const trace =
        stack && stack.trim().length > 0 ? ` | stack: ${stack.replace(/\n/g, " ↳ ")}` : "";
      diagLogs = [
        ...diagLogs.slice(-499),
        `${state.nowStamp()} [${level}] [${source}] ${message}${trace}`,
      ];
    },

    async readDeskLogs(tailLines = 200) {
      return diagLogs.slice(-Math.max(1, tailLines));
    },

    async clearDeskLogs() {
      diagLogs = [];
    },

    async deskLogPath() {
      return "(browser preview — in-memory log)";
    },

    async getLinuxGraphicsMode(): Promise<LinuxGraphicsModeStatusDto> {
      return {
        mode: previewLinuxGraphicsMode,
        effective_mode: "wayland",
        hybrid_gpu_detected: false,
        env_override: null,
        restart_required: false,
        is_linux: false,
      };
    },

    async setLinuxGraphicsMode(mode: LinuxGraphicsMode): Promise<LinuxGraphicsModeStatusDto> {
      if (mode !== "auto" && mode !== "wayland" && mode !== "x11" && mode !== "software") {
        throw new Error("Invalid Linux graphics mode. Expected auto, wayland, x11, or software.");
      }
      previewLinuxGraphicsMode = mode;
      return {
        mode: previewLinuxGraphicsMode,
        effective_mode: "wayland",
        hybrid_gpu_detected: false,
        env_override: null,
        restart_required: false,
        is_linux: false,
      };
    },

    async restartDeskApp(): Promise<void> {
      // No-op in browser preview mode.
    },

    async getPendingCrashReport() {
      return previewPendingCrashReport ? { ...previewPendingCrashReport } : null;
    },

    async dismissCrashReport(id) {
      if (!id || previewPendingCrashReport?.id === id) {
        previewPendingCrashReport = null;
      }
    },

    async setAppZoom(factor) {
      if (!Number.isFinite(factor)) {
        throw new Error("Zoom factor must be a finite number.");
      }
      return Math.min(1.5, Math.max(0.8, factor));
    },

    async detectDictationCompanion() {
      return {
        detected_tool: null,
        candidates_checked: ["superwhisper", "voxtype"],
      };
    },

    async getTraySettings() {
      return {
        close_to_tray: previewCloseToTray,
        tray_available: false,
      };
    },

    async setTraySettings(closeToTray) {
      previewCloseToTray = Boolean(closeToTray);
      return {
        close_to_tray: previewCloseToTray,
        tray_available: false,
      };
    },

    async quitApp() {
      // No-op in browser preview mode.
    },

    async mediaStatus() {
      return { supported: false, active_bus: null, players: [] };
    },

    async mediaControl() {
      throw new Error("System media control requires the desktop app.");
    },

    async listAudioDevices() {
      return { supported: false, devices: [] };
    },

    async mediaVolumeGet(_targetSink) {
      return { supported: false, volume: 0, muted: false };
    },

    async mediaVolumeSet(_volume, _targetSink) {
      return { supported: false, volume: 0, muted: false };
    },

    async mediaVolumeToggleMute(_targetSink) {
      return { supported: false, volume: 0, muted: false };
    },

    async listAmbientLoops() {
      return [];
    },

    async openAmbientLoopsFolder() {},

    async openDockedSlotExternal(slot, url) {
      validatePreviewDockedExternalUrl(slot, url);
    },
  };
}
