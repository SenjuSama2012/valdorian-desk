import { useEffect, useId, useRef, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";

export type ConfirmDialogProps = {
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  destructive?: boolean;
  queue?: {
    index: number;
    total: number;
  };
};

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function resolveConfirmButtonVariant(destructive: boolean): "destructive" | "default" {
  return destructive ? "destructive" : "default";
}

export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  onConfirm,
  onCancel,
  destructive = true,
  queue,
}: ConfirmDialogProps) {
  const dialogId = useId();
  const titleId = `${dialogId}-title`;
  const bodyId = `${dialogId}-body`;
  const hasBody = body.trim().length > 0;
  const panelRef = useRef<HTMLDivElement | null>(null);
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);

  useDismissLayer(`confirm-dialog-${dialogId}`, DISMISS_PRIORITY.blockingModal, true, onCancel, {
    occludesWebview: true,
  });

  useEffect(() => {
    const previousFocus =
      typeof document !== "undefined" && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    cancelButtonRef.current?.focus();
    return () => {
      if (previousFocus && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, []);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab") {
      return;
    }
    const panel = panelRef.current;
    if (!panel) {
      return;
    }
    const focusables = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
      (element) => element.tabIndex !== -1,
    );
    if (focusables.length === 0) {
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!first || !last) {
      return;
    }
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || !panel.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !panel.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }

  const content = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onCancel();
        }
      }}
    >
      <div
        ref={panelRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={hasBody ? bodyId : undefined}
        onKeyDown={handleKeyDown}
        className="max-h-[85vh] w-full max-w-md overflow-y-auto border border-border bg-card p-5 text-card-foreground shadow-lg"
        style={{ borderRadius: "var(--desk-radius)" }}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="m-0 text-base font-semibold leading-snug text-card-foreground">
            {title}
          </h2>
          {queue && queue.total > 1 ? (
            <span className="shrink-0 rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
              {queue.index} of {queue.total}
            </span>
          ) : null}
        </div>
        {hasBody ? (
          <p
            id={bodyId}
            className="mt-2.5 max-h-60 overflow-y-auto whitespace-pre-line break-words text-sm leading-relaxed text-muted-foreground"
          >
            {body}
          </p>
        ) : null}
        <div className="mt-5 flex items-center justify-end gap-2">
          <Button ref={cancelButtonRef} type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={resolveConfirmButtonVariant(destructive)}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(content, document.body) : content;
}
