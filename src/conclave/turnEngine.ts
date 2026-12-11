import type {
  ActiveTurnSnapshot,
  AgentStreamPayload,
  ApprovalDecisionResult,
} from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { MAX_QUEUED_PROMPTS } from "./conversationModel";
import {
  canonicalTargetKey,
  formatTargetKey,
  INITIAL_TURN_REGISTRY_STATE,
  parseTargetKey,
  turnRegistryReducer,
  type ActiveTurnState,
  type ChatSelection,
  type DrawerTarget,
  type QueuedPrompt,
  type TurnRegistryAction,
  type TurnRegistryState,
  type TurnTarget,
} from "./turnRegistryReducer";

export {
  canonicalTargetKey,
  formatTargetKey,
  INITIAL_TURN_REGISTRY_STATE,
  parseTargetKey,
  turnRegistryReducer,
  type ActiveTurnState,
  type ChatSelection,
  type DrawerTarget,
  type QueuedPrompt,
  type TurnRegistryAction,
  type TurnRegistryState,
  type TurnTarget,
};

export type TurnDispatchRequest =
  | {
      kind: "drawer";
      text: string;
      contextPrefix?: string | null;
      label: string;
      speaker: string;
      skipUserAppend?: boolean;
    }
  | {
      kind: "agent";
      text: string;
      label: string;
      speaker: string;
      skipUserAppend?: boolean;
    }
  | {
      kind: "room";
      text: string;
      agentIds: number[] | null;
      fromAgentId?: number | null;
      skipUserAppend?: boolean;
      label: string;
      speaker: string;
    };

export type TurnDispatchResult = {
  ok: boolean;
  failedAgentId?: number | null;
  error?: string | null;
};

export type TurnToastInput = {
  text: string;
  tone?: "info" | "success" | "error";
  sticky?: boolean;
  actionLabel?: string;
  onAction?: () => void;
};

export interface TurnEnginePort {
  streamTurn(
    target: TurnTarget,
    turnId: string,
    request: TurnDispatchRequest,
    onChannelEvent: (ev: AgentStreamPayload) => void,
  ): Promise<TurnDispatchResult>;
  cancelTurn(turnId: string): Promise<void>;
  respondApproval(
    turnId: string,
    runId: string,
    approvalId: string,
    decision: "once" | "deny",
  ): Promise<ApprovalDecisionResult>;
  listActiveTurns(): Promise<ActiveTurnSnapshot[]>;
  subscribeStream(handler: (ev: AgentStreamPayload) => void): () => void;
  logError(scope: string, message: string): void;
  pushToast(toast: TurnToastInput): string;
  dismissToast(id: string): void;
  isTargetVisible(target: TurnTarget): boolean;
  focusTarget(target: TurnTarget): void;
}

const MAX_SEQ_ENTRIES = 256;
const MAX_SETTLED_TURNS = 128;

export function generateTurnId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    return `${prefix}-${Date.now()}-${hex}`;
  }
  return `${prefix}-${Date.now()}`;
}

export function buildDrawerContent(text: string, contextPrefix?: string | null): string {
  const cleanPrefix = contextPrefix?.trim() ?? "";
  if (cleanPrefix.length === 0) {
    return text;
  }
  return `${cleanPrefix}\n\n${text}`;
}

function errorText(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return sanitizeDiagnosticsText(raw) || "Turn failed.";
}

export class TurnEngine {
  private state: TurnRegistryState = INITIAL_TURN_REGISTRY_STATE;
  private readonly listeners = new Set<() => void>();
  private readonly lastSeqByTurn = new Map<string, number>();
  private readonly settledTurnIds = new Set<string>();
  private readonly approvalToastIds = new Map<string, string>();
  private readonly inFlightApprovals = new Set<string>();
  private readonly port: TurnEnginePort;
  private unsubscribeStream: (() => void) | null = null;
  private disposed = false;

  constructor(port: TurnEnginePort) {
    this.port = port;
  }

  start(): () => void {
    this.disposed = false;
    this.unsubscribeStream?.();
    this.unsubscribeStream = this.port.subscribeStream((payload) => {
      this.handleStreamEvent(payload);
    });
    void this.hydrate();
    return () => {
      this.dispose();
    };
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribeStream?.();
    this.unsubscribeStream = null;
  }

  getState(): TurnRegistryState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private apply(action: TurnRegistryAction): void {
    const next = turnRegistryReducer(this.state, action);
    if (next !== this.state) {
      this.state = next;
      for (const listener of [...this.listeners]) {
        listener();
      }
    }
  }

  private recordSeq(turnId: string, seq: number): boolean {
    const prev = this.lastSeqByTurn.get(turnId);
    if (prev !== undefined && seq <= prev) {
      return false;
    }
    if (this.lastSeqByTurn.size >= MAX_SEQ_ENTRIES && !this.lastSeqByTurn.has(turnId)) {
      const oldest = this.lastSeqByTurn.keys().next().value;
      if (oldest !== undefined) {
        this.lastSeqByTurn.delete(oldest);
      }
    }
    this.lastSeqByTurn.set(turnId, seq);
    return true;
  }

  private markSettledOnce(turnId: string): boolean {
    if (this.settledTurnIds.has(turnId)) {
      return false;
    }
    if (this.settledTurnIds.size >= MAX_SETTLED_TURNS) {
      const oldest = this.settledTurnIds.keys().next().value;
      if (oldest !== undefined) {
        this.settledTurnIds.delete(oldest);
      }
    }
    this.settledTurnIds.add(turnId);
    this.lastSeqByTurn.delete(turnId);
    return true;
  }

  private dismissApprovalToast(targetKey: string): void {
    const toastId = this.approvalToastIds.get(targetKey);
    if (toastId) {
      this.port.dismissToast(toastId);
      this.approvalToastIds.delete(targetKey);
    }
  }

  async hydrate(): Promise<void> {
    try {
      const snapshots = await this.port.listActiveTurns();
      if (this.disposed || snapshots.length === 0) {
        return;
      }
      this.apply({ type: "HYDRATE_SNAPSHOTS", snapshots });
      for (const snap of snapshots) {
        const parsed = parseTargetKey(snap.target_key);
        if (!parsed || !snap.pending_approval) {
          continue;
        }
        const key = formatTargetKey(parsed);
        if (!this.port.isTargetVisible(parsed)) {
          this.dismissApprovalToast(key);
          const id = this.port.pushToast({
            text: `${snap.pending_approval.agent_name} needs approval to run ${snap.pending_approval.tool}`,
            tone: "info",
            sticky: true,
            actionLabel: "Review",
            onAction: () => this.port.focusTarget(parsed),
          });
          this.approvalToastIds.set(key, id);
        }
      }
    } catch (err: unknown) {
      this.port.logError("turn_engine", `hydrate failed: ${errorText(err)}`);
    }
  }

  handleStreamEvent(payload: AgentStreamPayload): void {
    if (this.disposed) {
      return;
    }
    if (typeof payload.seq === "number" && Number.isFinite(payload.seq)) {
      if (!this.recordSeq(payload.turn_id, payload.seq)) {
        return;
      }
    }

    const targetKey = payload.target_key
      ? canonicalTargetKey(payload.target_key.trim())
      : this.findKeyByTurnId(payload.turn_id);
    if (!targetKey) {
      return;
    }
    const parsedTarget = parseTargetKey(targetKey);
    if (!parsedTarget) {
      return;
    }

    const isTerminal = payload.kind === "done" || payload.kind === "error";
    const bumpOnTerminal = isTerminal ? this.markSettledOnce(payload.turn_id) : true;

    const prevTurn = this.state.turnsByTarget.get(targetKey);
    this.apply({ type: "STREAM_EVENT", payload, bumpOnTerminal });

    if (payload.kind === "approval_request" && payload.approval) {
      if (!this.port.isTargetVisible(parsedTarget)) {
        this.dismissApprovalToast(targetKey);
        const toastId = this.port.pushToast({
          text: `${payload.approval.agent_name} needs approval to run ${payload.approval.tool}`,
          tone: "info",
          sticky: true,
          actionLabel: "Review",
          onAction: () => this.port.focusTarget(parsedTarget),
        });
        this.approvalToastIds.set(targetKey, toastId);
      }
    } else if (payload.kind === "approval_resolved") {
      this.dismissApprovalToast(targetKey);
      if (payload.approval_choice === "expired") {
        this.port.pushToast({
          text: "Approval timed out before a decision was sent.",
          tone: "info",
        });
      }
    } else if (payload.kind === "done") {
      this.dismissApprovalToast(targetKey);
      if (!this.port.isTargetVisible(parsedTarget) && !payload.stopped) {
        const who = prevTurn?.speaker || payload.agent_name || "Agent";
        this.port.pushToast({
          text: `${who} replied`,
          tone: "success",
          actionLabel: "Open",
          onAction: () => this.port.focusTarget(parsedTarget),
        });
      }
      this.drainQueueFor(parsedTarget);
    } else if (payload.kind === "error") {
      this.dismissApprovalToast(targetKey);
      const cleanErr = sanitizeDiagnosticsText(payload.text || "Turn failed.");
      this.port.logError("turn_engine", `stream error on ${targetKey}: ${cleanErr}`);
    }
  }

  private findKeyByTurnId(turnId: string): string | null {
    for (const [key, turn] of this.state.turnsByTarget.entries()) {
      if (turn.turnId === turnId) {
        return key;
      }
    }
    return null;
  }

  private drainQueueFor(target: TurnTarget): void {
    const targetKey = formatTargetKey(target);
    const current = this.state.turnsByTarget.get(targetKey);
    if (current && current.busy) {
      return;
    }
    const queue = this.state.queuesByTarget.get(targetKey);
    if (!queue || queue.length === 0) {
      return;
    }
    const nextPrompt = queue[0];
    if (!nextPrompt) {
      return;
    }
    this.apply({ type: "SHIFT_QUEUED_PROMPT", targetKey, promptId: nextPrompt.id });
    const label = current?.label || targetKey;
    const speaker = current?.speaker || "Agent";

    let request: TurnDispatchRequest;
    if (target.kind === "drawer") {
      request = {
        kind: "drawer",
        text: nextPrompt.content,
        contextPrefix: nextPrompt.contextPrefix ?? null,
        label,
        speaker,
      };
    } else if (target.kind === "agent") {
      request = {
        kind: "agent",
        text: nextPrompt.content,
        label,
        speaker,
      };
    } else {
      request = {
        kind: "room",
        text: nextPrompt.content,
        agentIds: null,
        fromAgentId: null,
        label,
        speaker,
      };
    }

    void this.dispatch(target, request);
  }

  async dispatch(target: TurnTarget, request: TurnDispatchRequest): Promise<TurnDispatchResult> {
    const targetKey = formatTargetKey(target);
    const turnId = generateTurnId(target.kind);
    this.apply({
      type: "START_TURN",
      turnId,
      targetKey,
      label: request.label,
      speaker: request.speaker,
      startedAt: Date.now(),
    });

    try {
      const outcome = await this.port.streamTurn(target, turnId, request, (ev) => {
        this.handleStreamEvent(ev);
      });
      if (!outcome.ok) {
        const cleanErr = sanitizeDiagnosticsText(outcome.error ?? "Turn failed.");
        const bump = this.markSettledOnce(turnId);
        this.apply({
          type: "MARK_TURN_ERROR",
          targetKey,
          turnId,
          message: cleanErr,
          bumpRevision: bump,
        });
        this.dismissApprovalToast(targetKey);
        return { ok: false, failedAgentId: outcome.failedAgentId ?? null, error: cleanErr };
      }

      const bump = this.markSettledOnce(turnId);
      this.apply({
        type: "FINISH_TURN",
        targetKey,
        turnId,
        bumpRevision: bump,
      });
      this.dismissApprovalToast(targetKey);
      this.drainQueueFor(target);
      return outcome;
    } catch (err: unknown) {
      const cleanErr = errorText(err);
      const bump = this.markSettledOnce(turnId);
      this.apply({
        type: "MARK_TURN_ERROR",
        targetKey,
        turnId,
        message: cleanErr,
        bumpRevision: bump,
      });
      this.dismissApprovalToast(targetKey);
      this.port.logError("turn_engine", `dispatch failed on ${targetKey}: ${cleanErr}`);
      return { ok: false, failedAgentId: null, error: cleanErr };
    }
  }

  enqueue(target: TurnTarget, content: string, contextPrefix?: string | null): boolean {
    const targetKey = formatTargetKey(target);
    const trimmed = content.trim();
    if (!trimmed) {
      return false;
    }
    const existing = this.state.queuesByTarget.get(targetKey) ?? [];
    if (existing.length >= MAX_QUEUED_PROMPTS) {
      this.port.pushToast({
        text: `Queue is full (max ${MAX_QUEUED_PROMPTS} follow-ups).`,
        tone: "info",
      });
      return false;
    }
    this.apply({
      type: "ENQUEUE_PROMPT",
      targetKey,
      prompt: {
        id: generateTurnId("q"),
        content: trimmed,
        contextPrefix: contextPrefix ?? null,
      },
    });
    return true;
  }

  removeQueuedPrompt(target: TurnTarget, promptId: string): void {
    this.apply({
      type: "REMOVE_QUEUED_PROMPT",
      targetKey: formatTargetKey(target),
      promptId,
    });
  }

  updateQueuedPrompt(target: TurnTarget, promptId: string, content: string): void {
    const trimmed = content.trim();
    if (!trimmed) {
      this.removeQueuedPrompt(target, promptId);
      return;
    }
    this.apply({
      type: "UPDATE_QUEUED_PROMPT",
      targetKey: formatTargetKey(target),
      promptId,
      content: trimmed,
    });
  }

  clearQueue(targetKey: string): void {
    this.apply({ type: "CLEAR_QUEUE", targetKey });
  }

  async cancel(target: TurnTarget): Promise<void> {
    const targetKey = formatTargetKey(target);
    const active = this.state.turnsByTarget.get(targetKey);
    if (!active || !active.busy) {
      return;
    }
    this.apply({ type: "MARK_STOPPING", targetKey, turnId: active.turnId });
    this.dismissApprovalToast(targetKey);
    try {
      await this.port.cancelTurn(active.turnId);
    } catch (err: unknown) {
      const cleanErr = errorText(err);
      this.port.logError("turn_engine", `cancelTurn failed on ${targetKey}: ${cleanErr}`);
      this.port.pushToast({ text: `Could not stop turn: ${cleanErr}`, tone: "error" });
    }
  }

  async respondApproval(
    target: TurnTarget,
    runId: string,
    approvalId: string,
    decision: "once" | "deny",
  ): Promise<ApprovalDecisionResult | null> {
    const targetKey = formatTargetKey(target);
    const active = this.state.turnsByTarget.get(targetKey);
    if (!active) {
      throw new Error("No active turn for approval.");
    }
    const flightKey = `${active.turnId}:${approvalId}`;
    if (this.inFlightApprovals.has(flightKey)) {
      return null;
    }
    this.inFlightApprovals.add(flightKey);
    try {
      const res = await this.port.respondApproval(active.turnId, runId, approvalId, decision);
      this.dismissApprovalToast(targetKey);
      return res;
    } catch (err: unknown) {
      const cleanErr = errorText(err);
      this.port.logError("turn_engine", `respondApproval failed: ${cleanErr}`);
      throw new Error(cleanErr);
    } finally {
      this.inFlightApprovals.delete(flightKey);
    }
  }

  clearError(target: TurnTarget): void {
    this.apply({ type: "CLEAR_TURN_ERROR", targetKey: formatTargetKey(target) });
  }

  bumpRevision(target: TurnTarget): void {
    this.apply({ type: "BUMP_REVISION", targetKey: formatTargetKey(target) });
  }

  setDrawerTarget(target: DrawerTarget | null): void {
    this.apply({ type: "SET_DRAWER_TARGET", target });
  }

  setFollowRoom(followRoom: boolean): void {
    this.apply({ type: "SET_FOLLOW_ROOM", followRoom });
  }

  setChatSelection(selection: ChatSelection | null): void {
    this.apply({ type: "SET_CHAT_SELECTION", selection });
  }

  getTargetStatus(target: TurnTarget): "approval" | "running" | "idle" {
    const active = this.state.turnsByTarget.get(formatTargetKey(target));
    if (!active || !active.busy) {
      return "idle";
    }
    return active.pendingApproval ? "approval" : "running";
  }

  focusTarget(target: TurnTarget): void {
    this.port.focusTarget(target);
  }
}
