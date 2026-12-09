import { expect, test } from "bun:test";
import { enqueueProposal, readProposal, settleProposal, type McpProposal } from "./mcpApprovalQueue";

const first: McpProposal = {
  proposalId: "one",
  summary: "Delete board Focus.",
  tool: "delete_board",
};

const second: McpProposal = {
  proposalId: "two",
  summary: "Delete archived card Milk.",
  tool: "delete_board_card",
};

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

test("a proposal event is ignored unless it has an id, summary, and tool", () => {
  expect(readProposal({ proposalId: "one", summary: "Delete board Focus.", tool: "delete_board" })).toEqual(
    first,
  );
  expect(readProposal(null)).toBeNull();
  expect(readProposal({ proposalId: "", summary: "x", tool: "delete_board" })).toBeNull();
  expect(readProposal({ proposalId: "one", summary: 1, tool: "delete_board" })).toBeNull();
});
