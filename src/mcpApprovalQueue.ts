export type McpProposal = {
  proposalId: string;
  summary: string;
  tool: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function readProposal(value: unknown): McpProposal | null {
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
  return { proposalId, summary, tool };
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
