import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { X } from "lucide-react";

export type ToastTone = "info" | "success" | "warning" | "error";

export type DeskToast = {
  id: string;
  message: string;
  tone: ToastTone;
};

type ToastContextValue = {
  pushToast: (message: string, tone?: ToastTone) => void;
  dismissToast: (id: string) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

export function DeskToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<DeskToast[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, tone: ToastTone = "info") => {
      const id = crypto.randomUUID();
      setToasts((current) => [...current.slice(-3), { id, message, tone }]);
      window.setTimeout(() => {
        dismissToast(id);
      }, 4500);
    },
    [dismissToast],
  );

  return (
    <ToastContext.Provider value={{ pushToast, dismissToast }}>
      {children}
      {toasts.length > 0 ? (
        <div
          className="fixed right-4 bottom-10 z-50 flex max-w-sm flex-col gap-2"
          role="region"
          aria-label="Notifications"
          aria-live="polite"
        >
          {toasts.map((item) => (
            <div
              key={item.id}
              role="status"
              className="flex items-center justify-between gap-3 rounded-[var(--desk-radius)] border border-border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md"
            >
              <span>{item.message}</span>
              <button
                type="button"
                aria-label="Dismiss notification"
                className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                onClick={() => dismissToast(item.id)}
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useDeskToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("DeskToastProvider is missing");
  }
  return ctx;
}
