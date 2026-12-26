import { useEffect, useId, useRef, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Button } from "./components/ui/button";
import { DISMISS_PRIORITY, useDismissLayer } from "./hooks/use-global-shortcuts";
import { useMcpApproval } from "./mcpApprovalContext";

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function McpApprovalHost() {
  const { queue, head, minimized, notice, busyId, minimize, decide } = useMcpApproval();
  const dialogId = useId();
  const titleId = `${dialogId}-title`;
  const summaryId = `${dialogId}-summary`;
  const panelRef = useRef<HTMLDivElement | null>(null);
  const decideLaterRef = useRef<HTMLButtonElement | null>(null);

  const isOpen = head !== null && !minimized;

  useDismissLayer(`mcp-approval-${dialogId}`, DISMISS_PRIORITY.blockingModal, isOpen, minimize, {
    occludesWebview: true,
  });

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const previousFocus =
      typeof document !== "undefined" && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    decideLaterRef.current?.focus();
    return () => {
      if (previousFocus && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, [isOpen]);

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

  if (!isOpen || !head) {
    return null;
  }

  const callerLabel = head.actor && head.actor.trim().length > 0 ? head.actor : "Shared";
  const isBusy = busyId === head.proposalId;

  const content = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          minimize();
        }
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={summaryId}
        onKeyDown={handleKeyDown}
        className="flex max-h-[85vh] w-full max-w-lg flex-col border border-border bg-card text-card-foreground shadow-lg"
        style={{ borderRadius: "var(--desk-radius)" }}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border/60 px-5 pt-5 pb-3.5">
          <h2 id={titleId} className="m-0 text-base font-semibold leading-snug text-card-foreground">
            Approve MCP action
          </h2>
          <span className="shrink-0 rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
            1 of {queue.length}
          </span>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex items-center gap-1.5">
              <span className="text-muted-foreground">Tool:</span>
              <code className="rounded border border-border bg-muted px-2 py-0.5 font-mono text-[11px] font-medium text-foreground">
                {head.tool}
              </code>
            </div>
            <div className="inline-flex items-center gap-1.5">
              <span className="text-muted-foreground">Caller:</span>
              <span className="rounded border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-foreground">
                {callerLabel}
              </span>
            </div>
          </div>

          <p
            id={summaryId}
            className="whitespace-pre-line break-words text-sm leading-relaxed text-foreground"
          >
            {head.summary}
          </p>

          {notice ? (
            <div
              role="alert"
              className="rounded border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {notice}
            </div>
          ) : null}

          <p className="text-[11px] text-muted-foreground">
            Pressing Esc or clicking outside chooses Decide Later and keeps this request in the
            status bar without denying it.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border/60 px-5 py-3.5">
          <Button
            ref={decideLaterRef}
            type="button"
            variant="outline"
            disabled={isBusy}
            onClick={minimize}
          >
            Decide Later
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={isBusy}
            onClick={() => {
              void decide("deny", head.proposalId);
            }}
          >
            Deny
          </Button>
          <Button
            type="button"
            variant="default"
            disabled={isBusy}
            onClick={() => {
              void decide("approve", head.proposalId);
            }}
          >
            {isBusy ? "Working…" : "Approve"}
          </Button>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(content, document.body) : content;
}
