import { sanitizeDiagnosticsText } from "./diagnosticsFormat";
import type { DeskHost } from "./desk";

export const PROPOSAL_TTL_MS = 10 * 60_000;
export const PROPOSAL_SWEEP_INTERVAL_MS = 15_000;

export type McpProposal = {
  proposalId: string;
  summary: string;
  tool: string;
  actor?: string | null;
  createdAt?: string;
  expiresAt?: string;
};

export type McpApprovalSnapshot = {
  queue: readonly McpProposal[];
  minimized: boolean;
  notice: string | null;
  busyId: string | null;
  badgePulseSeq: number;
};

export type McpApprovalHostLike = Pick<
  DeskHost,
  "listPendingMcpProposals" | "mcpApprove" | "mcpDeny"
>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function errorText(err: unknown): string {
  const raw =
    typeof err === "string" && err.length > 0
      ? err
      : err instanceof Error && err.message.length > 0
        ? err.message
        : "The approval could not be saved.";
  return sanitizeDiagnosticsText(raw);
}

function isExpiredOrMissingProposalError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("expired") ||
    lower.includes("not found") ||
    lower.includes("unknown proposal") ||
    lower.includes("already")
  );
}

export function readProposal(value: unknown, nowMs: number = Date.now()): McpProposal | null {
  if (!isRecord(value)) {
    return null;
  }
  const proposalId = value.proposalId;
  const summary = value.summary;
  const tool = value.tool;
  if (typeof proposalId !== "string" || proposalId.length === 0) {
    return null;
  }
  if (typeof summary !== "string" || typeof tool !== "string" || tool.length === 0) {
    return null;
  }
  const out: McpProposal = { proposalId, summary, tool };
  if (typeof value.actor === "string") {
    const trimmed = value.actor.trim();
    out.actor = trimmed.length > 0 ? trimmed : null;
  } else if (value.actor === null) {
    out.actor = null;
  }
  if (typeof value.createdAt === "string" && Number.isFinite(Date.parse(value.createdAt))) {
    out.createdAt = value.createdAt;
  }
  if (typeof value.expiresAt === "string" && Number.isFinite(Date.parse(value.expiresAt))) {
    out.expiresAt = value.expiresAt;
  } else {
    out.expiresAt = new Date(nowMs + PROPOSAL_TTL_MS).toISOString();
  }
  return out;
}

export function enqueueProposal(queue: readonly McpProposal[], next: McpProposal): McpProposal[] {
  if (queue.some((item) => item.proposalId === next.proposalId)) {
    return [...queue];
  }
  return [...queue, next];
}

export function settleProposal(queue: readonly McpProposal[], proposalId: string): McpProposal[] {
  return queue.filter((item) => item.proposalId !== proposalId);
}

export function sweepExpiredProposals(
  queue: readonly McpProposal[],
  nowMs: number = Date.now(),
): McpProposal[] {
  return queue.filter((item) => {
    if (!item.expiresAt) {
      return true;
    }
    const expiresMs = Date.parse(item.expiresAt);
    if (!Number.isFinite(expiresMs)) {
      return true;
    }
    return expiresMs > nowMs;
  });
}

function makeInitialSnapshot(): McpApprovalSnapshot {
  return {
    queue: [],
    minimized: false,
    notice: null,
    busyId: null,
    badgePulseSeq: 0,
  };
}

export function createMcpApprovalStore(
  host: McpApprovalHostLike,
  options?: { now?: () => number },
) {
  const now = options?.now ?? (() => Date.now());
  let state: McpApprovalSnapshot = makeInitialSnapshot();
  const listeners = new Set<() => void>();
  const inFlight = new Set<string>();
  let active = false;
  let lockEpoch = 0;

  function emit() {
    for (const listener of [...listeners]) {
      listener();
    }
  }

  function setState(updater: (prev: McpApprovalSnapshot) => McpApprovalSnapshot) {
    const next = updater(state);
    if (next === state) {
      return;
    }
    state = next;
    emit();
  }

  function activate() {
    active = true;
  }

  function dispose() {
    // React StrictMode runs cleanup -> remount while preserving the store instance.
    // Never clear `listeners` here so useSyncExternalStore subscriptions stay alive.
    active = false;
  }

  function isActive() {
    return active;
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function getSnapshot(): McpApprovalSnapshot {
    return state;
  }

  function enqueue(raw: McpProposal) {
    const normalized =
      raw.expiresAt && Number.isFinite(Date.parse(raw.expiresAt))
        ? raw
        : { ...raw, expiresAt: new Date(now() + PROPOSAL_TTL_MS).toISOString() };
    setState((prev) => {
      if (prev.queue.some((item) => item.proposalId === normalized.proposalId)) {
        return prev;
      }
      const nextQueue = enqueueProposal(prev.queue, normalized);
      return {
        ...prev,
        queue: nextQueue,
        // Keep minimized if the user minimized pending approvals; pulse the badge instead.
        badgePulseSeq: prev.minimized ? prev.badgePulseSeq + 1 : prev.badgePulseSeq,
      };
    });
  }

  async function rehydrate(): Promise<void> {
    const epochAtStart = lockEpoch;
    try {
      const pending = await host.listPendingMcpProposals();
      if (lockEpoch !== epochAtStart) {
        return;
      }
      const currentNow = now();
      const parsed: McpProposal[] = [];
      for (const item of pending) {
        const read = readProposal(item, currentNow);
        if (read) {
          parsed.push(read);
        }
      }
      const alive = sweepExpiredProposals(parsed, currentNow);
      if (alive.length === 0) {
        return;
      }
      setState((prev) => {
        let nextQueue = prev.queue;
        for (const item of alive) {
          nextQueue = enqueueProposal(nextQueue, item);
        }
        if (nextQueue.length === prev.queue.length) {
          return prev;
        }
        return {
          ...prev,
          queue: nextQueue,
          badgePulseSeq: prev.minimized ? prev.badgePulseSeq + 1 : prev.badgePulseSeq,
        };
      });
    } catch {
      // Swallow lock/offline errors cleanly during mount rehydration.
    }
  }

  function minimize() {
    setState((prev) => (prev.minimized ? prev : { ...prev, minimized: true }));
  }

  function reopen() {
    setState((prev) => (prev.minimized ? { ...prev, minimized: false } : prev));
  }

  function sweepExpired(nowMs: number = now()) {
    setState((prev) => {
      if (prev.queue.length === 0) {
        return prev;
      }
      const nextQueue = sweepExpiredProposals(prev.queue, nowMs);
      if (nextQueue.length === prev.queue.length) {
        return prev;
      }
      return {
        ...prev,
        queue: nextQueue,
        minimized: nextQueue.length === 0 ? false : prev.minimized,
        notice: nextQueue.length === 0 ? null : prev.notice,
      };
    });
  }

  function settleAndResetIfEmpty(proposalId: string) {
    setState((prev) => {
      const nextQueue = settleProposal(prev.queue, proposalId);
      return {
        ...prev,
        queue: nextQueue,
        minimized: nextQueue.length === 0 ? false : prev.minimized,
        notice: null,
        busyId: prev.busyId === proposalId ? null : prev.busyId,
      };
    });
  }

  async function decide(kind: "approve" | "deny", proposalId: string): Promise<void> {
    if (inFlight.has(proposalId)) {
      return;
    }
    inFlight.add(proposalId);
    const epochAtStart = lockEpoch;
    setState((prev) => ({ ...prev, busyId: proposalId, notice: null }));
    try {
      if (kind === "approve") {
        await host.mcpApprove(proposalId);
      } else {
        await host.mcpDeny(proposalId);
      }
      if (lockEpoch !== epochAtStart) {
        return;
      }
      settleAndResetIfEmpty(proposalId);
    } catch (err: unknown) {
      if (lockEpoch !== epochAtStart) {
        return;
      }
      const msg = errorText(err);
      // Never trap the modal on deny or on an already-expired/missing proposal.
      if (kind === "deny" || isExpiredOrMissingProposalError(msg)) {
        settleAndResetIfEmpty(proposalId);
      } else {
        setState((prev) => ({
          ...prev,
          notice: msg,
          busyId: prev.busyId === proposalId ? null : prev.busyId,
        }));
      }
    } finally {
      inFlight.delete(proposalId);
    }
  }

  function clearForLock() {
    lockEpoch += 1;
    inFlight.clear();
    state = makeInitialSnapshot();
    emit();
  }

  return {
    activate,
    dispose,
    isActive,
    subscribe,
    getSnapshot,
    enqueue,
    rehydrate,
    minimize,
    reopen,
    sweepExpired,
    decide,
    clearForLock,
  };
}

export type McpApprovalStore = ReturnType<typeof createMcpApprovalStore>;
