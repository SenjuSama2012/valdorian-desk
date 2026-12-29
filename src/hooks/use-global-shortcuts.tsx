import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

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
  ceremony: 700,
  blockingModal: 500,
  contextMenu: 400,
  boardOverlay: 300,
  searchBar: 275,
  activeTurnStop: 250,
  agentDrawer: 200,
  cardSelection: 120,
  cardDetailPane: 100,
} as const;

export type DismissEntry = {
  id: string;
  priority: number;
  dismiss: () => void;
  /**
   * Whether this layer visually covers native child webviews (`research` / `calibre`).
   * Defaults to `true` ONLY when `priority >= DISMISS_PRIORITY.blockingModal`.
   */
  occludesWebview?: boolean;
};

type InternalDismissEntry = DismissEntry & {
  token: symbol;
};

/** Returns true if an entry should hide embedded native webviews while active. */
export function entryOccludesWebview(entry: DismissEntry): boolean {
  if (entry.occludesWebview !== undefined) {
    return entry.occludesWebview;
  }
  return entry.priority >= DISMISS_PRIORITY.blockingModal;
}

/** Counts active layers that visually occlude native child webviews. */
export function countWebviewOcclusions(entries: readonly DismissEntry[]): number {
  let count = 0;
  for (const entry of entries) {
    if (entryOccludesWebview(entry)) {
      count += 1;
    }
  }
  return count;
}

/**
 * Picks the highest-priority dismiss entry. Uses `>=` for LIFO tie-breaking so the most
 * recently mounted overlay at the same priority wins (e.g., AgentDrawer over a room pane).
 */
export function pickHighestDismiss(entries: readonly DismissEntry[]): DismissEntry | null {
  if (entries.length === 0) {
    return null;
  }
  let top = entries[0];
  for (let i = 1; i < entries.length; i += 1) {
    const entry = entries[i];
    if (entry && top && entry.priority >= top.priority) {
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
  if ("closest" in target && typeof target.closest === "function") {
    try {
      if (target.closest(".cm-editor") !== null) {
        return true;
      }
    } catch {
      // Ignore non-Element targets
    }
  }
  return false;
}

export const CHORD_NAV_ROUTES: Readonly<Record<string, string>> = {
  h: "/",
  f: "/focus",
  b: "/boards",
  c: "/calendar",
  l: "/lyceum",
  r: "/library",
  t: "/chat",
  s: "/settings",
};

export function resolveChordRoute(key: string): string | null {
  return CHORD_NAV_ROUTES[key.toLowerCase()] ?? null;
}

export type GlobalShortcutIntent =
  | { kind: "navigate"; path: string }
  | { kind: "toggle-sidebar" }
  | { kind: "toggle-agent-drawer" }
  | { kind: "toggle-focus-timer" }
  | { kind: "toggle-system-media" }
  | { kind: "toggle-audiobook" }
  | { kind: "open-command-palette" }
  | { kind: "open-shortcut-sheet" }
  | { kind: "open-field-manual" }
  | { kind: "zoom-in" }
  | { kind: "zoom-out" }
  | { kind: "zoom-reset" }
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
  const mod = input.metaKey || input.ctrlKey;
  // Global zoom shortcuts run ahead of hasBlockingModal and editable guards.
  if (mod && !input.altKey) {
    if (input.key === "=" || input.key === "+") {
      return { kind: "zoom-in" };
    }
    if (!input.shiftKey && input.key === "-") {
      return { kind: "zoom-out" };
    }
    if (!input.shiftKey && input.key === "0") {
      return { kind: "zoom-reset" };
    }
  }
  if (input.hasBlockingModal) {
    return null;
  }
  if (!mod && !input.altKey && !input.shiftKey && input.key === "F1") {
    return { kind: "open-field-manual" };
  }
  if (mod && !input.altKey && !input.shiftKey && input.key.toLowerCase() === "k") {
    return { kind: "open-command-palette" };
  }
  if (input.editable) {
    return null;
  }
  if (input.key === "?" && !mod && !input.altKey) {
    return { kind: "open-shortcut-sheet" };
  }
  if (input.altKey && !mod) {
    const lowerAlt = input.key.toLowerCase();
    if (lowerAlt === "t" && !input.shiftKey) {
      return { kind: "toggle-focus-timer" };
    }
    if (input.key === " " || input.key === "Spacebar") {
      return input.shiftKey ? { kind: "toggle-audiobook" } : { kind: "toggle-system-media" };
    }
    return null;
  }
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
  hasOpenOverlay: () => boolean;
  webviewOcclusionCount: number;
};

const DismissStackContext = createContext<DismissStackContextValue | null>(null);

export function DismissStackProvider({ children }: { children: ReactNode }) {
  const entriesRef = useRef<InternalDismissEntry[]>([]);
  const [webviewOcclusionCount, setWebviewOcclusionCount] = useState(0);

  const syncOcclusionCount = useCallback(() => {
    const next = countWebviewOcclusions(entriesRef.current);
    setWebviewOcclusionCount((prev) => (prev === next ? prev : next));
  }, []);

  const register = useCallback(
    (entry: DismissEntry) => {
      const token = Symbol(entry.id);
      entriesRef.current = [...entriesRef.current, { ...entry, token }];
      syncOcclusionCount();
      return () => {
        entriesRef.current = entriesRef.current.filter((item) => item.token !== token);
        syncOcclusionCount();
      };
    },
    [syncOcclusionCount],
  );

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

  const hasOpenOverlay = useCallback(() => {
    return entriesRef.current.some((item) => item.priority >= DISMISS_PRIORITY.searchBar);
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

  const value = useMemo<DismissStackContextValue>(
    () => ({ register, dismissTop, hasBlockingModal, hasOpenOverlay, webviewOcclusionCount }),
    [register, dismissTop, hasBlockingModal, hasOpenOverlay, webviewOcclusionCount],
  );

  return <DismissStackContext.Provider value={value}>{children}</DismissStackContext.Provider>;
}

export function useDismissLayer(
  id: string,
  priority: number,
  active: boolean,
  dismiss: () => void,
  options?: { occludesWebview?: boolean },
) {
  const ctx = useContext(DismissStackContext);
  const occludesWebview = options?.occludesWebview;
  useEffect(() => {
    if (!ctx || !active) {
      return;
    }
    return ctx.register({ id, priority, dismiss, occludesWebview });
  }, [ctx, id, priority, active, dismiss, occludesWebview]);
}

export function useHasBlockingModal(): () => boolean {
  const ctx = useContext(DismissStackContext);
  return useCallback(() => ctx?.hasBlockingModal() ?? false, [ctx]);
}

export function useHasOpenOverlay(): () => boolean {
  const ctx = useContext(DismissStackContext);
  return useCallback(() => ctx?.hasOpenOverlay() ?? false, [ctx]);
}

export function useWebviewOcclusionCount(): number {
  const ctx = useContext(DismissStackContext);
  return ctx?.webviewOcclusionCount ?? 0;
}

export function useGlobalShortcuts(handlers: {
  onNavigate: (path: string) => void;
  onToggleSidebar: () => void;
  onToggleAgentDrawer: () => void;
  onToggleFocusTimer?: () => void;
  onToggleSystemMedia?: () => void;
  onToggleAudiobook?: () => void;
  onOpenCommandPalette?: () => void;
  onOpenShortcutSheet?: () => void;
  onOpenFieldManual?: () => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onZoomReset?: () => void;
}) {
  const dismissCtx = useContext(DismissStackContext);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    let chordArmedAt: number | null = null;
    let chordTimer: number | null = null;

    function clearChord() {
      chordArmedAt = null;
      if (chordTimer !== null) {
        window.clearTimeout(chordTimer);
        chordTimer = null;
      }
    }

    function onKeyDown(event: KeyboardEvent) {
      const editable = isEditableTarget(event.target);
      const hasBlockingModal = dismissCtx ? dismissCtx.hasBlockingModal() : false;
      const mod = event.metaKey || event.ctrlKey;

      if (!editable && !hasBlockingModal && !mod && !event.altKey) {
        if (chordArmedAt !== null && Date.now() - chordArmedAt <= 1000) {
          const targetPath = resolveChordRoute(event.key);
          clearChord();
          if (targetPath) {
            event.preventDefault();
            handlersRef.current.onNavigate(targetPath);
            return;
          }
        } else if (event.key.toLowerCase() === "g" && !event.shiftKey) {
          clearChord();
          chordArmedAt = Date.now();
          chordTimer = window.setTimeout(() => {
            clearChord();
          }, 1000);
          return;
        } else {
          clearChord();
        }
      } else if (chordArmedAt !== null) {
        clearChord();
      }

      const intent = resolveGlobalShortcut({
        key: event.key,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        editable,
        hasBlockingModal,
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
      } else if (intent.kind === "toggle-focus-timer") {
        handlersRef.current.onToggleFocusTimer?.();
      } else if (intent.kind === "toggle-system-media") {
        handlersRef.current.onToggleSystemMedia?.();
      } else if (intent.kind === "toggle-audiobook") {
        handlersRef.current.onToggleAudiobook?.();
      } else if (intent.kind === "open-command-palette") {
        handlersRef.current.onOpenCommandPalette?.();
      } else if (intent.kind === "open-shortcut-sheet") {
        handlersRef.current.onOpenShortcutSheet?.();
      } else if (intent.kind === "open-field-manual") {
        if (handlersRef.current.onOpenFieldManual) {
          handlersRef.current.onOpenFieldManual();
        } else {
          window.dispatchEvent(new CustomEvent("valdorian:open-field-manual"));
        }
      } else if (intent.kind === "zoom-in") {
        handlersRef.current.onZoomIn?.();
      } else if (intent.kind === "zoom-out") {
        handlersRef.current.onZoomOut?.();
      } else if (intent.kind === "zoom-reset") {
        handlersRef.current.onZoomReset?.();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      clearChord();
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [dismissCtx]);
}
