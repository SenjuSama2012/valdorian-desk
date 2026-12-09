import { useEffect, useState } from "react";
import { ConfirmDialog } from "./ConfirmDialog";
import {
  enqueueProposal,
  readProposal,
  settleProposal,
  type McpProposal,
} from "./mcpApprovalQueue";

function errorText(err: unknown): string {
  if (typeof err === "string" && err.length > 0) {
    return err;
  }
  if (err instanceof Error && err.message.length > 0) {
    return err.message;
  }
  return "The approval could not be saved.";
}

export function McpApprovalHost() {
  const [queue, setQueue] = useState<readonly McpProposal[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const head = queue[0];

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    void import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen("desk://mcp-approval-requested", (event) => {
          const proposal = readProposal(event.payload);
          if (!proposal) {
            return;
          }
          setQueue((current) => enqueueProposal(current, proposal));
        }),
      )
      .then((unlisten) => {
        if (cancelled) {
          unlisten();
          return;
        }
        stop = unlisten;
      })
      .catch(() => {
        // The browser preview has no Tauri event bus.
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  async function decide(command: "mcp_approve" | "mcp_deny", proposalId: string) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke(command, { proposalId });
      setQueue((current) => settleProposal(current, proposalId));
      setNotice(null);
    } catch (err: unknown) {
      setNotice(errorText(err));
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
      queue={{ index: 1, total: queue.length }}
      onConfirm={() => {
        void decide("mcp_approve", head.proposalId);
      }}
      onCancel={() => {
        void decide("mcp_deny", head.proposalId);
      }}
    />
  );
}
