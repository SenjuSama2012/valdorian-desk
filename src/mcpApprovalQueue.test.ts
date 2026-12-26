import { describe, expect, test } from "bun:test";
import {
  createMcpApprovalStore,
  enqueueProposal,
  PROPOSAL_TTL_MS,
  readProposal,
  settleProposal,
  sweepExpiredProposals,
  type McpApprovalHostLike,
  type McpProposal,
} from "./mcpApprovalQueue";
import type { PendingMcpProposal } from "./desk";

const BASE_NOW_MS = Date.parse("2026-12-26T12:00:00.000Z");

const first: McpProposal = {
  proposalId: "one",
  summary: "Delete board Focus.",
  tool: "delete_board",
  expiresAt: new Date(BASE_NOW_MS + PROPOSAL_TTL_MS).toISOString(),
};

const second: McpProposal = {
  proposalId: "two",
  summary: "Delete archived card Milk.",
  tool: "delete_board_card",
  expiresAt: new Date(BASE_NOW_MS + PROPOSAL_TTL_MS).toISOString(),
};

function makeFakeHost(overrides?: Partial<McpApprovalHostLike>): {
  host: McpApprovalHostLike;
  approved: string[];
  denied: string[];
} {
  const approved: string[] = [];
  const denied: string[] = [];
  const host: McpApprovalHostLike = {
    listPendingMcpProposals: overrides?.listPendingMcpProposals ?? (async () => []),
    mcpApprove:
      overrides?.mcpApprove ??
      (async (id) => {
        approved.push(id);
      }),
    mcpDeny:
      overrides?.mcpDeny ??
      (async (id) => {
        denied.push(id);
      }),
  };
  return { host, approved, denied };
}

test("two proposals stay in arrival order", () => {
  const queued = enqueueProposal(enqueueProposal([], first), second);
  expect(queued.map((item) => item.proposalId)).toEqual(["one", "two"]);

  const duplicate = enqueueProposal(queued, {
    proposalId: "two",
    summary: "replaced",
    tool: "delete_board_card",
  });
  expect(duplicate.map((item) => item.summary)).toEqual([
    "Delete board Focus.",
    "Delete archived card Milk.",
  ]);

  const rest = settleProposal(duplicate, "one");
  expect(rest.map((item) => item.proposalId)).toEqual(["two"]);
});

test("readProposal validates required fields and fills expiresAt fallback and optional actor/createdAt", () => {
  expect(
    readProposal(
      { proposalId: "one", summary: "Delete board Focus.", tool: "delete_board" },
      BASE_NOW_MS,
    ),
  ).toEqual(first);

  expect(
    readProposal(
      {
        proposalId: "three",
        summary: "Delete template.",
        tool: "delete_board_template",
        actor: "Agent #7",
        createdAt: "2026-12-26T12:00:00.000Z",
        expiresAt: "2026-12-26T12:10:00.000Z",
      },
      BASE_NOW_MS,
    ),
  ).toEqual({
    proposalId: "three",
    summary: "Delete template.",
    tool: "delete_board_template",
    actor: "Agent #7",
    createdAt: "2026-12-26T12:00:00.000Z",
    expiresAt: "2026-12-26T12:10:00.000Z",
  });

  expect(
    readProposal(
      { proposalId: "four", summary: "Delete.", tool: "delete_board", actor: null },
      BASE_NOW_MS,
    )?.actor,
  ).toBeNull();

  expect(readProposal(null, BASE_NOW_MS)).toBeNull();
  expect(readProposal({ proposalId: "", summary: "x", tool: "delete_board" }, BASE_NOW_MS)).toBeNull();
  expect(readProposal({ proposalId: "one", summary: 1, tool: "delete_board" }, BASE_NOW_MS)).toBeNull();
});

test("sweepExpiredProposals drops entries at or past expiresAt", () => {
  const expired: McpProposal = {
    proposalId: "old",
    summary: "Expired.",
    tool: "delete_board",
    expiresAt: new Date(BASE_NOW_MS).toISOString(),
  };
  const alive: McpProposal = {
    proposalId: "fresh",
    summary: "Alive.",
    tool: "delete_board",
    expiresAt: new Date(BASE_NOW_MS + 1000).toISOString(),
  };
  const noExpiry: McpProposal = {
    proposalId: "legacy",
    summary: "Legacy.",
    tool: "delete_board",
  };
  expect(
    sweepExpiredProposals([expired, alive, noExpiry], BASE_NOW_MS).map((item) => item.proposalId),
  ).toEqual(["fresh", "legacy"]);
});

describe("createMcpApprovalStore", () => {
  test("minimize never denies, and new proposals arriving while minimized stay minimized and pulse badge", () => {
    const { host, denied } = makeFakeHost();
    const store = createMcpApprovalStore(host, { now: () => BASE_NOW_MS });
    store.activate();

    store.enqueue(first);
    expect(store.getSnapshot().minimized).toBe(false);
    expect(store.getSnapshot().badgePulseSeq).toBe(0);

    store.minimize();
    expect(store.getSnapshot().minimized).toBe(true);
    expect(denied).toEqual([]);

    store.enqueue(second);
    const snap = store.getSnapshot();
    expect(snap.minimized).toBe(true);
    expect(snap.queue.map((p) => p.proposalId)).toEqual(["one", "two"]);
    expect(snap.badgePulseSeq).toBe(1);

    store.reopen();
    expect(store.getSnapshot().minimized).toBe(false);
  });

  test("StrictMode activate -> dispose -> activate preserves useSyncExternalStore listeners", () => {
    const { host } = makeFakeHost();
    const store = createMcpApprovalStore(host, { now: () => BASE_NOW_MS });
    let notifications = 0;
    const unsub = store.subscribe(() => {
      notifications += 1;
    });

    store.activate();
    expect(store.isActive()).toBe(true);
    store.dispose();
    expect(store.isActive()).toBe(false);
    store.activate();
    expect(store.isActive()).toBe(true);

    store.enqueue(first);
    expect(notifications).toBe(1);
    expect(store.getSnapshot().queue).toHaveLength(1);
    unsub();
  });

  test("rehydrate loads non-expired pending proposals and clearForLock wipes queue and minimized state", async () => {
    const pending: PendingMcpProposal[] = [
      {
        proposalId: "p-alive",
        tool: "delete_focus_line",
        summary: "Delete Focus line #1.",
        actor: "Agent #2",
        createdAt: new Date(BASE_NOW_MS - 60_000).toISOString(),
        expiresAt: new Date(BASE_NOW_MS + 60_000).toISOString(),
      },
      {
        proposalId: "p-expired",
        tool: "delete_board",
        summary: "Old delete.",
        actor: null,
        createdAt: new Date(BASE_NOW_MS - 700_000).toISOString(),
        expiresAt: new Date(BASE_NOW_MS - 1_000).toISOString(),
      },
    ];
    const { host } = makeFakeHost({
      listPendingMcpProposals: async () => pending,
    });
    const store = createMcpApprovalStore(host, { now: () => BASE_NOW_MS });
    await store.rehydrate();
    expect(store.getSnapshot().queue.map((p) => p.proposalId)).toEqual(["p-alive"]);
    expect(store.getSnapshot().queue[0]?.actor).toBe("Agent #2");

    store.minimize();
    expect(store.getSnapshot().minimized).toBe(true);
    store.clearForLock();
    expect(store.getSnapshot().queue).toEqual([]);
    expect(store.getSnapshot().minimized).toBe(false);
    expect(store.getSnapshot().notice).toBeNull();
  });

  test("sweepExpired drops stale proposals and resets minimized when queue empties", () => {
    let clock = BASE_NOW_MS;
    const { host } = makeFakeHost();
    const store = createMcpApprovalStore(host, { now: () => clock });
    store.enqueue({
      proposalId: "short",
      tool: "delete_board",
      summary: "Short TTL.",
      expiresAt: new Date(BASE_NOW_MS + 10_000).toISOString(),
    });
    store.minimize();
    expect(store.getSnapshot().minimized).toBe(true);

    clock = BASE_NOW_MS + 15_000;
    store.sweepExpired();
    expect(store.getSnapshot().queue).toEqual([]);
    expect(store.getSnapshot().minimized).toBe(false);
  });

  test("decide settles approve/deny, guards double-submit, and keeps modal open on transient approve error", async () => {
    let failApprove = true;
    const { host, approved, denied } = makeFakeHost({
      mcpApprove: async (id) => {
        if (failApprove) {
          throw new Error("Temporary SQLite busy");
        }
        approved.push(id);
      },
    });
    const store = createMcpApprovalStore(host, { now: () => BASE_NOW_MS });
    store.enqueue(first);
    store.enqueue(second);

    await store.decide("approve", "one");
    expect(store.getSnapshot().queue).toHaveLength(2);
    expect(store.getSnapshot().notice).toContain("Temporary SQLite busy");

    failApprove = false;
    await store.decide("approve", "one");
    expect(approved).toEqual(["one"]);
    expect(store.getSnapshot().queue.map((p) => p.proposalId)).toEqual(["two"]);
    expect(store.getSnapshot().notice).toBeNull();

    await store.decide("deny", "two");
    expect(denied).toEqual(["two"]);
    expect(store.getSnapshot().queue).toEqual([]);
  });
});
