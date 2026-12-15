import { useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "./ConfirmDialog";
import { useDesk } from "./desk";
import { sanitizeDiagnosticsText } from "./diagnosticsFormat";
import { enqueueProposal, settleProposal, type McpProposal } from "./mcpApprovalQueue";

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

export function McpApprovalHost() {
  const desk = useDesk();
  const [queue, setQueue] = useState<readonly McpProposal[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const inFlightRef = useRef<Set<string>>(new Set());
  const head = queue[0];

  useEffect(() => {
    return desk.subscribe("mcp-approval-requested", (proposal) => {
      setQueue((current) => enqueueProposal(current, proposal));
    });
  }, [desk]);

  async function decide(kind: "approve" | "deny", proposalId: string) {
    if (inFlightRef.current.has(proposalId)) {
      return;
    }
    inFlightRef.current.add(proposalId);
    try {
      if (kind === "approve") {
        await desk.mcpApprove(proposalId);
      } else {
        await desk.mcpDeny(proposalId);
      }
      setQueue((current) => settleProposal(current, proposalId));
      setNotice(null);
    } catch (err: unknown) {
      const msg = errorText(err);
      // Never trap the modal on deny or on an already-expired proposal.
      if (kind === "deny" || isExpiredOrMissingProposalError(msg)) {
        setQueue((current) => settleProposal(current, proposalId));
        setNotice(null);
      } else {
        setNotice(msg);
      }
    } finally {
      inFlightRef.current.delete(proposalId);
    }
  }

  if (!head) {
    return null;
  }

  const body = notice ? `${head.summary} ${notice}` : head.summary;
  return (
    <ConfirmDialog
      title="Approve this change"
      body={body}
      confirmLabel="Approve"
      destructive={false}
      queue={{ index: 1, total: queue.length }}
      onConfirm={() => {
        void decide("approve", head.proposalId);
      }}
      onCancel={() => {
        void decide("deny", head.proposalId);
      }}
    />
  );
}
