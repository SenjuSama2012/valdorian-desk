import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from "react";

export const GLOBAL_ROOM_SHORTCUTS: readonly string[] = [
  "/",
  "/focus",
  "/boards",
  "/calendar",
  "/library",
  "/lyceum",
  "/chat",
];

/** Deterministic Esc close priority (highest priority closes first). */
export const DISMISS_PRIORITY = {
  blockingModal: 500,
  contextMenu: 400,
  boardOverlay: 300,
  searchBar: 275,
  activeTurnStop: 250,
  agentDrawer: 200,
  cardDetailPane: 100,
} as const;

export type DismissEntry = {
  id: string;
  priority: number;
  dismiss: () => void;
};

export function pickHighestDismiss(entries: readonly DismissEntry[]): DismissEntry | null {
  if (entries.length === 0) {
    return null;
  }
  let top = entries[0];
  for (const entry of entries) {
    if (top && entry.priority > top.priority) {
      top = entry;
    }
  }
  return top ?? null;
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") {
    return false;
  }
  if ("tagName" in target && typeof target.tagName === "string") {
    const tag = target.tagName.toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
      return true;
    }
  }
  if ("isContentEditable" in target && target.isContentEditable === true) {
    return true;
  }
  return false;
}

export type GlobalShortcutIntent =
  | { kind: "navigate"; path: string }
  | { kind: "toggle-sidebar" }
  | { kind: "toggle-agent-drawer" }
  | { kind: "dismiss" }
  | null;

export function resolveGlobalShortcut(input: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  editable: boolean;
  hasBlockingModal: boolean;
}): GlobalShortcutIntent {
  if (input.key === "Escape") {
    return { kind: "dismiss" };
  }
  if (input.editable || input.hasBlockingModal) {
    return null;
  }
  const mod = input.metaKey || input.ctrlKey;
  if (!mod || input.altKey || input.shiftKey) {
    return null;
  }
  const lower = input.key.toLowerCase();
  if (lower === "b") {
    return { kind: "toggle-sidebar" };
  }
  if (lower === "j") {
    return { kind: "toggle-agent-drawer" };
  }
  if (input.key === ",") {
    return { kind: "navigate", path: "/settings" };
  }
  const index = Number(input.key) - 1;
  if (Number.isInteger(index) && index >= 0 && index < GLOBAL_ROOM_SHORTCUTS.length) {
    const path = GLOBAL_ROOM_SHORTCUTS[index];
    if (path) {
      return { kind: "navigate", path };
    }
  }
  return null;
}

type DismissStackContextValue = {
  register: (entry: DismissEntry) => () => void;
  dismissTop: () => boolean;
  hasBlockingModal: () => boolean;
};

const DismissStackContext = createContext<DismissStackContextValue | null>(null);

export function DismissStackProvider({ children }: { children: ReactNode }) {
  const entriesRef = useRef<DismissEntry[]>([]);

  const register = useCallback((entry: DismissEntry) => {
    entriesRef.current = [...entriesRef.current.filter((item) => item.id !== entry.id), entry];
    return () => {
      entriesRef.current = entriesRef.current.filter((item) => item.id !== entry.id);
    };
  }, []);

  const dismissTop = useCallback(() => {
    const top = pickHighestDismiss(entriesRef.current);
    if (!top) {
      return false;
    }
    top.dismiss();
    return true;
  }, []);

  const hasBlockingModal = useCallback(() => {
    return entriesRef.current.some((item) => item.priority >= DISMISS_PRIORITY.blockingModal);
  }, []);

  useEffect(() => {
    function onEscapeKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") {
        return;
      }
      if (dismissTop()) {
        event.preventDefault();
      }
    }
    window.addEventListener("keydown", onEscapeKeyDown);
    return () => window.removeEventListener("keydown", onEscapeKeyDown);
  }, [dismissTop]);

  return (
    <DismissStackContext.Provider value={{ register, dismissTop, hasBlockingModal }}>
      {children}
    </DismissStackContext.Provider>
  );
}

export function useDismissLayer(id: string, priority: number, active: boolean, dismiss: () => void) {
  const ctx = useContext(DismissStackContext);
  useEffect(() => {
    if (!ctx || !active) {
      return;
    }
    return ctx.register({ id, priority, dismiss });
  }, [ctx, id, priority, active, dismiss]);
}

export function useHasBlockingModal(): () => boolean {
  const ctx = useContext(DismissStackContext);
  return useCallback(() => ctx?.hasBlockingModal() ?? false, [ctx]);
}

export function useGlobalShortcuts(handlers: {
  onNavigate: (path: string) => void;
  onToggleSidebar: () => void;
  onToggleAgentDrawer: () => void;
}) {
  const dismissCtx = useContext(DismissStackContext);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const intent = resolveGlobalShortcut({
        key: event.key,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        editable: isEditableTarget(event.target),
        hasBlockingModal: dismissCtx ? dismissCtx.hasBlockingModal() : false,
      });
      if (!intent || intent.kind === "dismiss") {
        return;
      }
      event.preventDefault();
      if (intent.kind === "navigate") {
        handlersRef.current.onNavigate(intent.path);
      } else if (intent.kind === "toggle-sidebar") {
        handlersRef.current.onToggleSidebar();
      } else if (intent.kind === "toggle-agent-drawer") {
        handlersRef.current.onToggleAgentDrawer();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dismissCtx]);
}
