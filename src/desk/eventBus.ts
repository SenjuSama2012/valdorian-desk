import { readStoreNote } from "../conclave/storeChanged";
import { readProposal } from "../mcpApprovalQueue";
import { isSafeVoxRoute } from "./voxBell";
import type {
  AgentStreamPayload,
  CrashKind,
  CrashReportDto,
  DeskHostEventName,
  DeskHostEvents,
  DockedWebviewErrorEvent,
  UpdateProgressPayload,
  VoxBellCategory,
  VoxBellEventPayload,
  VoxBellSeverity,
} from "./types";

type ListenerMap = {
  [K in DeskHostEventName]: Set<(payload: DeskHostEvents[K]) => void>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export type InProcessBus = ReturnType<typeof createInProcessBus>;

export function createInProcessBus() {
  const listeners: ListenerMap = {
    "store-changed": new Set(),
    "sync-updated": new Set(),
    "focus-changed": new Set(),
    "agent-stream": new Set(),
    "onboarding-updated": new Set(),
    "auth-updated": new Set(),
    "research-url": new Set(),
    "calibre-url": new Set(),
    "vault-changed": new Set(),
    "mcp-approval-requested": new Set(),
    "mcp-listener-error": new Set(),
    "update-progress": new Set(),
    "vox-bell": new Set(),
    "webview-crash-loop": new Set(),
    "docked-webview-error": new Set(),
    "crash-captured": new Set(),
    "minimized-to-tray": new Set(),
    "tray-restored": new Set(),
    "navigate": new Set(),
  };

  function subscribe<K extends DeskHostEventName>(
    topic: K,
    handler: (payload: DeskHostEvents[K]) => void,
  ): () => void {
    const bucket = listeners[topic];
    bucket.add(handler);
    return () => {
      bucket.delete(handler);
    };
  }

  function emit<K extends DeskHostEventName>(topic: K, payload: DeskHostEvents[K]): void {
    const bucket = listeners[topic];
    for (const handler of [...bucket]) {
      handler(payload);
    }
  }

  return { subscribe, emit };
}

export function parseStoreChangedPayload(raw: unknown): DeskHostEvents["store-changed"] {
  if (raw === null || raw === undefined) {
    return null;
  }
  return readStoreNote(raw, Date.now());
}

export function parseAuthUpdatedPayload(raw: unknown): DeskHostEvents["auth-updated"] {
  if (isRecord(raw) && typeof raw.locked === "boolean") {
    return { locked: raw.locked };
  }
  return undefined;
}

export function parseNavigatePayload(raw: unknown): { path: string } | null {
  if (!isRecord(raw) || typeof raw.path !== "string") {
    return null;
  }
  return isSafeVoxRoute(raw.path) ? { path: raw.path } : null;
}

export function parseVaultChangedPayload(
  raw: unknown,
): { vaultId: string; changedRelPaths: string[]; overflow: boolean } | null {
  if (!isRecord(raw) || typeof raw.vaultId !== "string" || raw.vaultId.length === 0) {
    return null;
  }
  const changedRelPaths = Array.isArray(raw.changedRelPaths)
    ? raw.changedRelPaths.filter((p): p is string => typeof p === "string")
    : [];
  const overflow = raw.overflow === true;
  return { vaultId: raw.vaultId, changedRelPaths, overflow };
}

export function parseResearchUrlPayload(raw: unknown): { url?: string } | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (raw.url === undefined) {
    return {};
  }
  if (typeof raw.url === "string") {
    return { url: raw.url };
  }
  return null;
}

export function parseMcpApprovalPayload(
  raw: unknown,
): DeskHostEvents["mcp-approval-requested"] | null {
  return readProposal(raw);
}

export function parseMcpListenerErrorPayload(raw: unknown): string | null | undefined {
  if (raw === null || raw === undefined) {
    return null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return undefined;
}

export function parseUpdateProgressPayload(raw: unknown): UpdateProgressPayload | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (typeof raw.stage !== "string" || typeof raw.downloaded !== "number") {
    return null;
  }
  if (raw.total !== null && typeof raw.total !== "number") {
    return null;
  }
  return {
    stage: raw.stage,
    downloaded: raw.downloaded,
    total: raw.total,
  };
}

function isVoxBellCategory(value: unknown): value is VoxBellCategory {
  return (
    value === "agent" ||
    value === "mcp" ||
    value === "focus" ||
    value === "sync" ||
    value === "system"
  );
}

function isVoxBellSeverity(value: unknown): value is VoxBellSeverity {
  return value === "info" || value === "warn" || value === "error";
}

export function parseVoxBellPayload(raw: unknown): VoxBellEventPayload | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (
    typeof raw.id !== "string" ||
    raw.id.trim().length === 0 ||
    !isVoxBellCategory(raw.category) ||
    !isVoxBellSeverity(raw.severity) ||
    typeof raw.title !== "string" ||
    typeof raw.detail !== "string" ||
    typeof raw.createdAt !== "string"
  ) {
    return null;
  }
  const jumpRoute = typeof raw.jumpRoute === "string" && raw.jumpRoute.length > 0 ? raw.jumpRoute : undefined;
  return {
    id: raw.id,
    category: raw.category,
    severity: raw.severity,
    title: raw.title,
    detail: raw.detail,
    ...(jumpRoute ? { jumpRoute } : {}),
    createdAt: raw.createdAt,
  };
}

export function parseWebviewCrashLoopPayload(raw: unknown): { slot: string } | null {
  if (!isRecord(raw) || typeof raw.slot !== "string") {
    return null;
  }
  const slot = raw.slot.trim();
  if (slot.length === 0) {
    return null;
  }
  return { slot };
}

export function parseDockedWebviewErrorPayload(raw: unknown): DockedWebviewErrorEvent | null {
  if (!isRecord(raw) || typeof raw.slot !== "string" || typeof raw.message !== "string") {
    return null;
  }
  const slot = raw.slot.trim();
  const message = raw.message.trim();
  if (slot.length === 0 || message.length === 0) {
    return null;
  }
  return { slot, message };
}

function isCrashKind(value: unknown): value is CrashKind {
  return (
    value === "rust_panic" ||
    value === "webkit_process_terminated" ||
    value === "webkit_crash_loop"
  );
}

export function parseCrashReportPayload(raw: unknown): CrashReportDto | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (
    typeof raw.id !== "string" ||
    raw.id.trim().length === 0 ||
    !isCrashKind(raw.kind) ||
    typeof raw.occurredAt !== "string" ||
    typeof raw.appVersion !== "string" ||
    typeof raw.os !== "string" ||
    typeof raw.detail !== "string" ||
    typeof raw.isWebkitCrash !== "boolean" ||
    typeof raw.promptRecovery !== "boolean"
  ) {
    return null;
  }
  const slot =
    typeof raw.slot === "string" ? raw.slot : raw.slot === null || raw.slot === undefined ? null : undefined;
  if (slot === undefined) {
    return null;
  }
  const reason =
    typeof raw.reason === "string"
      ? raw.reason
      : raw.reason === null || raw.reason === undefined
        ? null
        : undefined;
  if (reason === undefined) {
    return null;
  }
  return {
    id: raw.id,
    kind: raw.kind,
    occurredAt: raw.occurredAt,
    appVersion: raw.appVersion,
    os: raw.os,
    slot,
    reason,
    detail: raw.detail,
    isWebkitCrash: raw.isWebkitCrash,
    promptRecovery: raw.promptRecovery,
  };
}

function isStreamKind(value: unknown): value is AgentStreamPayload["kind"] {
  switch (value) {
    case "delta":
    case "reasoning":
    case "tool":
    case "tool_progress":
    case "status":
    case "usage":
    case "approval_request":
    case "approval_resolved":
    case "speaker_start":
    case "step_done":
    case "done":
    case "error":
      return true;
    default:
      return false;
  }
}

export function parseAgentStreamPayload(raw: unknown): AgentStreamPayload | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (
    typeof raw.turn_id !== "string" ||
    typeof raw.target_key !== "string" ||
    !isStreamKind(raw.kind) ||
    typeof raw.text !== "string"
  ) {
    return null;
  }
  const out: AgentStreamPayload = {
    turn_id: raw.turn_id,
    target_key: raw.target_key,
    kind: raw.kind,
    text: raw.text,
    prompt_tokens: typeof raw.prompt_tokens === "number" ? raw.prompt_tokens : 0,
    completion_tokens: typeof raw.completion_tokens === "number" ? raw.completion_tokens : 0,
  };
  if (typeof raw.seq === "number" && Number.isFinite(raw.seq)) {
    out.seq = raw.seq;
  }
  if (typeof raw.agent_name === "string" || raw.agent_name === null) {
    out.agent_name = raw.agent_name;
  }
  if (typeof raw.stopped === "boolean") {
    out.stopped = raw.stopped;
  }
  if (isRecord(raw.tool_call)) {
    const tc = raw.tool_call;
    if (
      typeof tc.id === "string" &&
      typeof tc.name === "string" &&
      (tc.status === "running" || tc.status === "ok" || tc.status === "error")
    ) {
      out.tool_call = {
        id: tc.id,
        name: tc.name,
        status: tc.status,
        summary: typeof tc.summary === "string" || tc.summary === null ? tc.summary : null,
        duration_ms:
          typeof tc.duration_ms === "number" || tc.duration_ms === null ? tc.duration_ms : null,
      };
    }
  }
  if (isRecord(raw.approval)) {
    const ap = raw.approval;
    if (
      typeof ap.approval_id === "string" &&
      typeof ap.run_id === "string" &&
      typeof ap.agent_name === "string" &&
      typeof ap.host_label === "string" &&
      typeof ap.tool === "string" &&
      typeof ap.risk === "string" &&
      typeof ap.command === "string" &&
      typeof ap.description === "string" &&
      Array.isArray(ap.choices) &&
      typeof ap.expires_at_ms === "number"
    ) {
      out.approval = {
        approval_id: ap.approval_id,
        run_id: ap.run_id,
        agent_name: ap.agent_name,
        host_label: ap.host_label,
        tool: ap.tool,
        risk: ap.risk,
        command: ap.command,
        description: ap.description,
        choices: ap.choices.filter((c): c is "once" | "deny" => c === "once" || c === "deny"),
        expires_at_ms: ap.expires_at_ms,
      };
    }
  }
  if (typeof raw.approval_id === "string" || raw.approval_id === null) {
    out.approval_id = raw.approval_id;
  }
  if (
    raw.approval_choice === "once" ||
    raw.approval_choice === "deny" ||
    raw.approval_choice === "expired" ||
    raw.approval_choice === null
  ) {
    out.approval_choice = raw.approval_choice;
  }
  return out;
}
