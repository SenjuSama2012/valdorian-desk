import { describe, expect, test } from "bun:test";
import type {
  ActiveTurnSnapshot,
  AgentStreamPayload,
  ApprovalDecisionResult,
  ApprovalRequestPayload,
} from "@/desk";
import {
  formatTargetKey,
  parseTargetKey,
  TurnEngine,
  type TurnDispatchRequest,
  type TurnDispatchResult,
  type TurnEnginePort,
  type TurnTarget,
  type TurnToastInput,
} from "./turnEngine";

function makeApproval(overrides: Partial<ApprovalRequestPayload> = {}): ApprovalRequestPayload {
  return {
    approval_id: "app-1",
    run_id: "run-1",
    agent_name: "Zero-Two",
    host_label: "127.0.0.1:8642",
    tool: "terminal",
    risk: "medium",
    command: "rm -rf /tmp/demo",
    description: "delete demo",
    choices: ["once", "deny"],
    expires_at_ms: Date.now() + 60_000,
    ...overrides,
  };
}

function createHarness(opts?: {
  visible?: (target: TurnTarget) => boolean;
  snapshots?: ActiveTurnSnapshot[];
  streamHandler?: (
    target: TurnTarget,
    turnId: string,
    request: TurnDispatchRequest,
    emit: (ev: AgentStreamPayload) => void,
  ) => Promise<TurnDispatchResult>;
  approvalHandler?: () => Promise<ApprovalDecisionResult>;
}) {
  const streamListeners = new Set<(ev: AgentStreamPayload) => void>();
  const toasts: Array<TurnToastInput & { id: string }> = [];
  const dismissedToasts: string[] = [];
  const loggedErrors: Array<{ scope: string; message: string }> = [];
  const dispatched: Array<{ target: TurnTarget; turnId: string; request: TurnDispatchRequest }> = [];
  let approvalCalls = 0;
  let toastSeq = 0;

  const port: TurnEnginePort = {
    streamTurn: async (target, turnId, request, onChannelEvent) => {
      dispatched.push({ target, turnId, request });
      if (opts?.streamHandler) {
        return opts.streamHandler(target, turnId, request, onChannelEvent);
      }
      return { ok: true };
    },
    cancelTurn: async () => undefined,
    respondApproval: async (_turnId, _runId, _approvalId, decision) => {
      approvalCalls += 1;
      if (opts?.approvalHandler) {
        return opts.approvalHandler();
      }
      return { status: "applied", choice: decision, message: null };
    },
    listActiveTurns: async () => opts?.snapshots ?? [],
    subscribeStream: (handler) => {
      streamListeners.add(handler);
      return () => streamListeners.delete(handler);
    },
    logError: (scope, message) => {
      loggedErrors.push({ scope, message });
    },
    pushToast: (toast) => {
      toastSeq += 1;
      const id = `toast-${toastSeq}`;
      toasts.push({ ...toast, id });
      return id;
    },
    dismissToast: (id) => {
      dismissedToasts.push(id);
    },
    isTargetVisible: (target) => (opts?.visible ? opts.visible(target) : true),
    focusTarget: () => undefined,
  };

  const emitGlobal = (ev: AgentStreamPayload) => {
    for (const fn of streamListeners) {
      fn(ev);
    }
  };

  const engine = new TurnEngine(port);
  return {
    engine,
    emitGlobal,
    toasts,
    dismissedToasts,
    loggedErrors,
    dispatched,
    getApprovalCalls: () => approvalCalls,
  };
}

describe("TurnEngine", () => {
  test("parseTargetKey rejects prototype-pollution keys, leading zeros, and unsafe integers", () => {
    expect(parseTargetKey("drawer:12")).toEqual({ kind: "drawer", id: 12 });
    expect(parseTargetKey("agent:1")).toEqual({ kind: "agent", id: 1 });
    expect(parseTargetKey("room:99")).toEqual({ kind: "room", id: 99 });
    expect(parseTargetKey("__proto__:1")).toBeNull();
    expect(parseTargetKey("constructor:1")).toBeNull();
    expect(parseTargetKey("drawer:01")).toBeNull();
    expect(parseTargetKey("drawer:0")).toBeNull();
    expect(parseTargetKey("drawer:-5")).toBeNull();
    expect(parseTargetKey("drawer:999999999999999999999999")).toBeNull();
  });

  test("deduplicates seq and settles revision exactly once per turnId while preserving mid-turn step_done", async () => {
    const { engine } = createHarness({
      streamHandler: async (_target, turnId, _req, emit) => {
        // Duplicate seq=1 must only apply once
        emit({
          turn_id: turnId,
          target_key: "room:4",
          seq: 1,
          kind: "delta",
          text: "First ",
          prompt_tokens: 0,
          completion_tokens: 0,
        });
        emit({
          turn_id: turnId,
          target_key: "room:4",
          seq: 1,
          kind: "delta",
          text: "DUPLICATE ",
          prompt_tokens: 0,
          completion_tokens: 0,
        });
        // Mid-turn step_done bumps revision once (1)
        emit({
          turn_id: turnId,
          target_key: "room:4",
          seq: 2,
          kind: "step_done",
          text: "",
          prompt_tokens: 0,
          completion_tokens: 0,
        });
        // Terminal done bumps revision once (2)
        emit({
          turn_id: turnId,
          target_key: "room:4",
          seq: 3,
          kind: "done",
          text: "",
          prompt_tokens: 0,
          completion_tokens: 0,
          stopped: false,
        });
        return { ok: true };
      },
    });
    const stop = engine.start();

    const target: TurnTarget = { kind: "room", id: 4 };
    const res = await engine.dispatch(target, {
      kind: "room",
      text: "Status",
      agentIds: null,
      label: "War Room",
      speaker: "Diablo",
    });
    expect(res.ok).toBe(true);
    // 1 for step_done + 1 for done (IPC return must NOT double-bump revision!)
    expect(engine.getState().revisionByTarget.get("room:4")).toBe(2);
    stop();
  });

  test("post-lock hydrated queue auto-drains without templatesRef and preserves contextPrefix on edit", async () => {
    const snapshots: ActiveTurnSnapshot[] = [
      {
        turn_id: "hydrated-turn-1",
        target_key: "drawer:7",
        agent_id: 2,
        agent_name: "Rimuru",
        started_at_ms: Date.now() - 1000,
        content: "Working...",
        reasoning: "",
        tool_calls: [],
        pending_approval: null,
      },
    ];
    const { engine, emitGlobal, dispatched } = createHarness({ snapshots });
    const stop = engine.start();
    await engine.hydrate();

    const target: TurnTarget = { kind: "drawer", id: 7 };
    expect(engine.enqueue(target, "Initial follow-up", "Read-only desk context: board 3.")).toBe(
      true,
    );
    const queued = engine.getState().queuesByTarget.get("drawer:7") ?? [];
    expect(queued.length).toBe(1);
    const promptId = queued[0]?.id ?? "";
    engine.updateQueuedPrompt(target, promptId, "Edited follow-up");

    // Verify contextPrefix survived edit
    const afterEdit = engine.getState().queuesByTarget.get("drawer:7") ?? [];
    expect(afterEdit[0]?.content).toBe("Edited follow-up");
    expect(afterEdit[0]?.contextPrefix).toBe("Read-only desk context: board 3.");

    // Completing hydrated turn auto-drains the queued prompt
    emitGlobal({
      turn_id: "hydrated-turn-1",
      target_key: "drawer:7",
      seq: 5,
      kind: "done",
      text: "",
      prompt_tokens: 0,
      completion_tokens: 0,
      stopped: false,
    });
    await new Promise((r) => setTimeout(r, 10));

    expect(dispatched.length).toBe(1);
    expect(dispatched[0]?.request.kind).toBe("drawer");
    if (dispatched[0]?.request.kind === "drawer") {
      expect(dispatched[0].request.text).toBe("Edited follow-up");
      expect(dispatched[0].request.contextPrefix).toBe("Read-only desk context: board 3.");
      expect(dispatched[0].request.speaker).toBe("Rimuru");
    }
    stop();
  });

  test("respondApproval guards against double-submit and visibility gates approval toasts", async () => {
    let releaseApproval: (() => void) | null = null;
    const { engine, emitGlobal, toasts, getApprovalCalls } = createHarness({
      visible: () => false,
      approvalHandler: () =>
        new Promise<ApprovalDecisionResult>((resolve) => {
          releaseApproval = () =>
            resolve({ status: "applied", choice: "once", message: null });
        }),
    });
    const stop = engine.start();
    const target: TurnTarget = { kind: "agent", id: 9 };
    const key = formatTargetKey(target);

    emitGlobal({
      turn_id: "t-app",
      target_key: key,
      seq: 1,
      kind: "approval_request",
      text: "",
      prompt_tokens: 0,
      completion_tokens: 0,
      approval: makeApproval(),
    });
    // Hidden target triggers sticky approval toast
    expect(toasts.length).toBe(1);
    expect(toasts[0]?.sticky).toBe(true);

    // Fire two concurrent approval clicks -> only 1 IPC call allowed
    const p1 = engine.respondApproval(target, "run-1", "app-1", "once");
    const p2 = engine.respondApproval(target, "run-1", "app-1", "once");
    const r2 = await p2;
    expect(r2).toBeNull();
    expect(getApprovalCalls()).toBe(1);

    releaseApproval?.();
    const r1 = await p1;
    expect(r1?.status).toBe("applied");
    stop();
  });

  test("suppresses approval toasts when isTargetVisible returns true (#43)", () => {
    const { engine, emitGlobal, toasts } = createHarness({
      visible: () => true,
    });
    const stop = engine.start();
    const target: TurnTarget = { kind: "agent", id: 12 };

    emitGlobal({
      turn_id: "t-vis",
      target_key: formatTargetKey(target),
      seq: 1,
      kind: "approval_request",
      text: "",
      prompt_tokens: 0,
      completion_tokens: 0,
      approval: makeApproval(),
    });
    expect(toasts.length).toBe(0);
    stop();
  });

  test("cleans up lastSeqByTurn after terminal done so seq:1 is not dropped later (#43)", () => {
    const { engine, emitGlobal } = createHarness({ visible: () => true });
    const stop = engine.start();
    const target: TurnTarget = { kind: "drawer", id: 55 };
    const key = formatTargetKey(target);

    emitGlobal({
      turn_id: "t-reuse",
      target_key: key,
      seq: 1,
      kind: "delta",
      text: "first",
      prompt_tokens: 0,
      completion_tokens: 0,
    });
    emitGlobal({
      turn_id: "t-reuse",
      target_key: key,
      seq: 2,
      kind: "done",
      text: "",
      prompt_tokens: 0,
      completion_tokens: 0,
    });

    // If lastSeqByTurn retained seq=2 for "t-reuse", a new seq=1 event would be dropped.
    emitGlobal({
      turn_id: "t-reuse",
      target_key: key,
      seq: 1,
      kind: "delta",
      text: "after-cleanup",
      prompt_tokens: 0,
      completion_tokens: 0,
    });
    expect(engine.getState().turnsByTarget.get(key)?.live).toBe("after-cleanup");
    stop();
  });

  test("clearQueue removes all queued prompts for a target and prevents auto-drain on done", async () => {
    const { engine, emitGlobal, dispatched } = createHarness({ visible: () => true });
    const stop = engine.start();
    const target: TurnTarget = { kind: "agent", id: 21 };
    const key = formatTargetKey(target);

    emitGlobal({
      turn_id: "t-clear-q",
      target_key: key,
      seq: 1,
      kind: "delta",
      text: "working",
      prompt_tokens: 0,
      completion_tokens: 0,
    });

    expect(engine.enqueue(target, "follow-up 1")).toBe(true);
    expect(engine.enqueue(target, "follow-up 2")).toBe(true);
    expect(engine.getState().queuesByTarget.get(key)).toHaveLength(2);

    engine.clearQueue(key);
    expect(engine.getState().queuesByTarget.get(key)).toBeUndefined();

    emitGlobal({
      turn_id: "t-clear-q",
      target_key: key,
      seq: 2,
      kind: "done",
      text: "",
      prompt_tokens: 0,
      completion_tokens: 0,
      stopped: true,
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(dispatched).toHaveLength(0);
    stop();
  });
});
