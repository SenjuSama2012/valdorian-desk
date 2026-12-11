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
import { RotateCcw, X } from "lucide-react";
import { isEditableTarget } from "../hooks/use-global-shortcuts";

export const UNDO_TOAST_TTL_MS = 8_000;

export type UndoableCommand = {
  id: string;
  label: string;
  undo: () => Promise<void> | void;
  expiresAt: number;
};

export type RegisterUndoInput = {
  label: string;
  undo: () => Promise<void> | void;
  ttlMs?: number;
};

export type CommandUndoContextValue = {
  activeUndo: UndoableCommand | null;
  registerUndo: (input: RegisterUndoInput) => string;
  triggerUndo: () => Promise<boolean>;
  dismissUndo: () => void;
};

const CommandUndoContext = createContext<CommandUndoContextValue | null>(null);

export function createUndoEntry(input: RegisterUndoInput, nowMs = Date.now()): UndoableCommand {
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `undo-${nowMs}-${Math.random().toString(36).slice(2, 8)}`;
  const ttl = input.ttlMs ?? UNDO_TOAST_TTL_MS;
  return {
    id,
    label: input.label.trim() || "Action completed",
    undo: input.undo,
    expiresAt: nowMs + ttl,
  };
}

export function isUndoEntryActive(entry: UndoableCommand | null, nowMs = Date.now()): boolean {
  return entry !== null && entry.expiresAt > nowMs;
}

export function CommandUndoProvider({ children }: { children: ReactNode }) {
  const [activeUndo, setActiveUndo] = useState<UndoableCommand | null>(null);
  const [running, setRunning] = useState(false);
  const timerRef = useRef<number | null>(null);
  const activeRef = useRef<UndoableCommand | null>(null);
  activeRef.current = activeUndo;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const dismissUndo = useCallback(() => {
    clearTimer();
    setActiveUndo(null);
  }, [clearTimer]);

  const registerUndo = useCallback(
    (input: RegisterUndoInput): string => {
      clearTimer();
      const entry = createUndoEntry(input);
      setActiveUndo(entry);
      const ttl = input.ttlMs ?? UNDO_TOAST_TTL_MS;
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setActiveUndo((current) => (current?.id === entry.id ? null : current));
      }, ttl);
      return entry.id;
    },
    [clearTimer],
  );

  const triggerUndo = useCallback(async (): Promise<boolean> => {
    const current = activeRef.current;
    if (!current || running) {
      return false;
    }
    clearTimer();
    setActiveUndo(null);
    setRunning(true);
    try {
      await current.undo();
      return true;
    } finally {
      setRunning(false);
    }
  }, [clearTimer, running]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!activeRef.current) {
        return;
      }
      if (isEditableTarget(event.target)) {
        return;
      }
      const mod = event.ctrlKey || event.metaKey;
      if (mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "z") {
        event.preventDefault();
        void triggerUndo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      clearTimer();
    };
  }, [triggerUndo, clearTimer]);

  const value = useMemo<CommandUndoContextValue>(
    () => ({
      activeUndo,
      registerUndo,
      triggerUndo,
      dismissUndo,
    }),
    [activeUndo, registerUndo, triggerUndo, dismissUndo],
  );

  return (
    <CommandUndoContext.Provider value={value}>
      {children}
      {activeUndo ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-12 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-[var(--desk-radius)] border border-border bg-popover px-3.5 py-2 text-xs text-popover-foreground shadow-lg"
        >
          <span className="max-w-xs truncate">{activeUndo.label}</span>
          <button
            type="button"
            disabled={running}
            onClick={() => void triggerUndo()}
            className="inline-flex items-center gap-1 rounded-[calc(var(--desk-radius)*0.6)] border border-primary/40 bg-primary/10 px-2 py-0.5 font-medium text-primary hover:bg-primary/20 disabled:opacity-50"
          >
            <RotateCcw size={12} aria-hidden="true" />
            <span>Undo</span>
            <kbd className="ml-0.5 rounded bg-muted px-1 text-[10px] text-muted-foreground">
              Ctrl+Z
            </kbd>
          </button>
          <button
            type="button"
            aria-label="Dismiss undo notice"
            onClick={dismissUndo}
            className="rounded p-0.5 text-muted-foreground hover:text-foreground"
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </CommandUndoContext.Provider>
  );
}

export function useCommandUndo(): CommandUndoContextValue {
  const ctx = useContext(CommandUndoContext);
  if (!ctx) {
    throw new Error("CommandUndoProvider is missing");
  }
  return ctx;
}

export function useOptionalCommandUndo(): CommandUndoContextValue | null {
  return useContext(CommandUndoContext);
}
