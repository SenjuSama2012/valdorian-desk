import { createContext, useContext, type ReactNode } from "react";
import type { DeskHost } from "./client";

const DeskContext = createContext<DeskHost | null>(null);

export function DeskProvider({ host, children }: { host: DeskHost; children: ReactNode }) {
  return <DeskContext.Provider value={host}>{children}</DeskContext.Provider>;
}

export function useDesk(): DeskHost {
  const host = useContext(DeskContext);
  if (!host) {
    throw new Error("useDesk must be used inside a <DeskProvider>.");
  }
  return host;
}
