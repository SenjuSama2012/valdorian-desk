import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { registerBeforeDeskLock } from "./App";
import { useDesk } from "./desk";
import {
  createMcpApprovalStore,
  PROPOSAL_SWEEP_INTERVAL_MS,
  type McpApprovalSnapshot,
  type McpApprovalStore,
  type McpProposal,
} from "./mcpApprovalQueue";

const McpApprovalContext = createContext<McpApprovalStore | null>(null);

export function McpApprovalProvider({ children }: { children: ReactNode }) {
  const desk = useDesk();
  const storeRef = useRef<McpApprovalStore | null>(null);
  if (storeRef.current === null) {
    storeRef.current = createMcpApprovalStore(desk);
  }
  const store = storeRef.current;

  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const hasPending = snapshot.queue.length > 0;

  useEffect(() => {
    store.activate();
    void store.rehydrate();
    const unsubProposal = desk.subscribe("mcp-approval-requested", (proposal) => {
      store.enqueue(proposal);
    });
    const unsubBeforeLock = registerBeforeDeskLock(() => store.clearForLock());
    const unsubAuth = desk.subscribe("auth-updated", (payload) => {
      if (payload?.locked === true) {
        store.clearForLock();
      }
    });
    return () => {
      unsubProposal();
      unsubBeforeLock();
      unsubAuth();
      store.dispose();
    };
  }, [desk, store]);

  useEffect(() => {
    if (!hasPending) {
      return;
    }
    const timer = window.setInterval(() => {
      store.sweepExpired();
    }, PROPOSAL_SWEEP_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [hasPending, store]);

  return <McpApprovalContext.Provider value={store}>{children}</McpApprovalContext.Provider>;
}

export type McpApprovalValue = McpApprovalSnapshot & {
  head: McpProposal | null;
  minimize: () => void;
  reopen: () => void;
  decide: (kind: "approve" | "deny", proposalId: string) => Promise<void>;
};

export function useMcpApproval(): McpApprovalValue {
  const store = useContext(McpApprovalContext);
  if (!store) {
    throw new Error("useMcpApproval must be used inside McpApprovalProvider");
  }
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return useMemo(
    () => ({
      ...snapshot,
      head: snapshot.queue[0] ?? null,
      minimize: store.minimize,
      reopen: store.reopen,
      decide: store.decide,
    }),
    [snapshot, store],
  );
}
