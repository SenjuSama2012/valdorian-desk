import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { clampPopoverLeft, type StatusWidgetId } from "./statusBarModel";

type WidgetPopoverProps = {
  open: boolean;
  title: string;
  widgetId: string;
  order?: readonly StatusWidgetId[];
  barEl: HTMLElement | null;
  triggerEl: HTMLButtonElement | null;
  onMove?: (delta: -1 | 1) => void;
  onClose: () => void;
  children: ReactNode;
};

type Coords = {
  left: number;
  bottom: number;
};

export function WidgetPopover({
  open,
  title,
  widgetId,
  order,
  barEl,
  triggerEl,
  onMove,
  onClose,
  children,
}: WidgetPopoverProps) {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<Coords>({ left: 8, bottom: 38 });

  const recomputePosition = useCallback(() => {
    if (!open || !triggerEl || !barEl) {
      return;
    }
    const triggerRect = triggerEl.getBoundingClientRect();
    const barRect = barEl.getBoundingClientRect();
    const popoverWidth = popoverRef.current?.offsetWidth ?? 320;
    const left = clampPopoverLeft(
      triggerRect.left + triggerRect.width / 2,
      popoverWidth,
      window.innerWidth,
      8,
    );
    const bottom = Math.max(8, window.innerHeight - barRect.top + 6);
    setCoords((prev) => (prev.left === left && prev.bottom === bottom ? prev : { left, bottom }));
  }, [open, triggerEl, barEl]);

  useLayoutEffect(() => {
    if (!open) {
      return;
    }
    recomputePosition();
  }, [open, order, recomputePosition]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onResize = () => recomputePosition();
    window.addEventListener("resize", onResize);

    let observer: ResizeObserver | null = null;
    if (barEl && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => recomputePosition());
      observer.observe(barEl);
    }

    return () => {
      window.removeEventListener("resize", onResize);
      observer?.disconnect();
    };
  }, [open, barEl, recomputePosition]);

  const closeAndReturnFocus = useCallback(() => {
    onClose();
    triggerEl?.focus();
  }, [onClose, triggerEl]);

  useDismissLayer(
    `status-bar-popover-${widgetId}`,
    DISMISS_PRIORITY.contextMenu,
    open,
    closeAndReturnFocus,
    { occludesWebview: true },
  );

  // Click-outside dismissal (without stealing focus back to trigger)
  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (popoverRef.current?.contains(target)) {
        return;
      }
      if (triggerEl?.contains(target)) {
        return;
      }
      onClose();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, triggerEl, onClose]);

  if (!open) {
    return null;
  }

  const index = order ? order.findIndex((id) => id === widgetId) : -1;

  return (
    <div
      ref={popoverRef}
      style={{ left: `${coords.left}px`, bottom: `${coords.bottom}px` }}
      className="fixed z-40 w-80 max-w-[calc(100vw-1rem)] rounded-[var(--desk-radius)] border border-border bg-popover p-3 text-xs text-popover-foreground shadow-md"
      role="dialog"
      aria-modal="true"
      aria-label={`${title} details`}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <strong className="text-foreground">{title}</strong>
        <div className="flex items-center gap-1">
          {order && onMove ? (
            <>
              <button
                type="button"
                aria-label="Move widget left"
                title="Move widget left"
                disabled={index <= 0}
                className="rounded p-1 hover:bg-accent disabled:opacity-40"
                onClick={() => onMove(-1)}
              >
                <ArrowLeft size={12} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Move widget right"
                title="Move widget right"
                disabled={index < 0 || index >= order.length - 1}
                className="rounded p-1 hover:bg-accent disabled:opacity-40"
                onClick={() => onMove(1)}
              >
                <ArrowRight size={12} aria-hidden="true" />
              </button>
            </>
          ) : null}
          <button
            type="button"
            aria-label="Close popover"
            title="Close"
            className="rounded p-1 hover:bg-accent"
            onClick={closeAndReturnFocus}
          >
            <X size={12} aria-hidden="true" />
          </button>
        </div>
      </div>
      {children}
    </div>
  );
}
