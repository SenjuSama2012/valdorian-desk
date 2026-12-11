import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { useOptionalVoxBell } from "@/desk/voxBell";

export type ToastTone = "info" | "success" | "warning" | "error";

export type PushToastOptions = {
  persistent?: boolean;
  actionLabel?: string;
  onAction?: () => void;
};

export type DeskToast = {
  id: string;
  message: string;
  tone: ToastTone;
  persistent: boolean;
  actionLabel?: string;
  onAction?: () => void;
};

type ToastContextValue = {
  pushToast: (message: string, tone?: ToastTone, options?: PushToastOptions) => string;
  dismissToast: (id: string) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

function toastToneClass(tone: ToastTone): string {
  switch (tone) {
    case "warning":
      return "border-amber-500/60 bg-popover text-popover-foreground";
    case "error":
      return "border-destructive/60 bg-popover text-popover-foreground";
    case "success":
      return "border-emerald-500/50 bg-popover text-popover-foreground";
    default:
      return "border-border bg-popover text-popover-foreground";
  }
}

export function DeskToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<DeskToast[]>([]);
  const voxBell = useOptionalVoxBell();

  const dismissToast = useCallback((id: string) => {
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, tone: ToastTone = "info", options?: PushToastOptions): string => {
      const id = crypto.randomUUID();
      const persistent = options?.persistent === true;
      if (voxBell?.quietMode && tone !== "error" && !persistent) {
        voxBell.pushBellEvent({
          id,
          category: "system",
          severity: tone === "warning" ? "warn" : "info",
          title: message,
          detail: "",
        });
        return id;
      }
      const next: DeskToast = {
        id,
        message,
        tone,
        persistent,
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
      };
      setToasts((current) => {
        // Exempt persistent toasts (e.g., Hermes Approval Needed) from transient eviction.
        const keptPersistent = current.filter((item) => item.persistent);
        const keptTransient = current.filter((item) => !item.persistent);
        if (persistent) {
          return [...keptPersistent, next, ...keptTransient.slice(-3)];
        }
        return [...keptPersistent, ...keptTransient.slice(-2), next];
      });
      if (!persistent) {
        window.setTimeout(() => {
          dismissToast(id);
        }, 4500);
      }
      return id;
    },
    [dismissToast, voxBell],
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
              className={`flex items-center justify-between gap-2.5 rounded-[var(--desk-radius)] border px-3 py-2 text-sm shadow-md ${toastToneClass(item.tone)}`}
            >
              <span className="min-w-0 flex-1 break-words text-xs">{item.message}</span>
              <div className="flex shrink-0 items-center gap-1.5">
                {item.actionLabel && item.onAction ? (
                  <button
                    type="button"
                    className="rounded-[calc(var(--desk-radius)*0.6)] border border-primary/40 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/20"
                    onClick={() => {
                      item.onAction?.();
                      if (!item.persistent) {
                        dismissToast(item.id);
                      }
                    }}
                  >
                    {item.actionLabel}
                  </button>
                ) : null}
                <button
                  type="button"
                  aria-label="Dismiss notification"
                  className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                  onClick={() => dismissToast(item.id)}
                >
                  <X size={14} />
                </button>
              </div>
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
