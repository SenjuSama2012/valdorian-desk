import { useId } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { Markdown } from "../markdown";
import type { AssetContext } from "../markdown/parser";

export function ProseCompareModal({
  heading,
  subtitle,
  currentLabel = "Your Current Version",
  currentTitle,
  currentBody,
  incomingLabel,
  incomingTitle,
  incomingBody,
  applyLabel = "Apply (Saves Checkpoint First)",
  keepLabel = "Keep Mine",
  assetContext,
  onApply,
  onKeep,
  onDismiss,
}: {
  heading: string;
  subtitle: string;
  currentLabel?: string;
  currentTitle: string;
  currentBody: string;
  incomingLabel: string;
  incomingTitle: string;
  incomingBody: string;
  applyLabel?: string;
  keepLabel?: string;
  assetContext?: AssetContext;
  onApply: () => void;
  onKeep: () => void;
  /** Optional cancel handler for Esc / X close without writing to disk. Falls back to `onKeep`. */
  onDismiss?: () => void;
}) {
  const modalId = useId();
  const handleDismiss = onDismiss ?? onKeep;
  useDismissLayer(`lyceum-prose-compare-${modalId}`, DISMISS_PRIORITY.blockingModal, true, handleDismiss, {
    occludesWebview: true,
  });

  const modalNode = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={heading}
    >
      <div className="flex max-h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-[var(--desk-radius)] border border-border bg-card shadow-xl">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">{heading}</h2>
            <p className="text-xs text-muted-foreground">{subtitle}</p>
          </div>
          <button
            type="button"
            aria-label="Close comparison"
            onClick={handleDismiss}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 md:grid-cols-2">
          <div className="flex flex-col rounded border border-border bg-background/70 p-3">
            <div className="mb-2 border-b border-border pb-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {currentLabel}
              </div>
              <div className="truncate text-sm font-semibold">{currentTitle || "Untitled"}</div>
            </div>
            <div className="prose-sm max-h-[55vh] overflow-y-auto text-sm">
              <Markdown source={currentBody} assetContext={assetContext} />
            </div>
          </div>

          <div className="flex flex-col rounded border border-primary/50 bg-background/70 p-3">
            <div className="mb-2 border-b border-border pb-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                {incomingLabel}
              </div>
              <div className="truncate text-sm font-semibold">{incomingTitle || "Untitled"}</div>
            </div>
            <div className="prose-sm max-h-[55vh] overflow-y-auto text-sm">
              <Markdown source={incomingBody} assetContext={assetContext} />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-3 text-xs">
          <button
            type="button"
            onClick={onKeep}
            className="rounded border border-border bg-background px-3 py-1.5 font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {keepLabel}
          </button>
          <button
            type="button"
            onClick={onApply}
            className="rounded bg-primary px-3.5 py-1.5 font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {applyLabel}
          </button>
        </div>
      </div>
    </div>
  );
  return typeof document !== "undefined" ? createPortal(modalNode, document.body) : modalNode;
}
