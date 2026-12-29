import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Layers } from "lucide-react";
import type { PaperSurfaceId } from "@/desk/roomUiState";

export const PAPER_SURFACE_OPTIONS: readonly {
  readonly id: PaperSurfaceId;
  readonly label: string;
  readonly gist: string;
}[] = [
  { id: "clean-matte", label: "Clean Matte", gist: "Flat theme surface (default)." },
  { id: "cotton-vellum", label: "Cotton Vellum", gist: "Fine archival rag grain." },
  { id: "ruled-linen", label: "Ruled Linen", gist: "Subtle lined writing paper." },
  { id: "parchment-scriptorium", label: "Parchment", gist: "Warm aged scriptorium sheet." },
  { id: "slate-felt", label: "Slate Felt", gist: "Matte woven blotter surface." },
];

export interface PaperSurfacePopoverProps {
  value: PaperSurfaceId;
  onSelect: (next: PaperSurfaceId) => void;
}

/**
 * Portaled non-modal popover (z-[45]) letting writers choose a tactile paper surface per pane.
 */
export function PaperSurfacePopover({ value, onSelect }: PaperSurfacePopoverProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const activeLabel = PAPER_SURFACE_OPTIONS.find((o) => o.id === value)?.label ?? "Clean Matte";

  const toggleOpen = () => {
    if (!open && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const left = Math.max(8, Math.min(rect.right - 208, window.innerWidth - 216));
      const top = Math.min(rect.bottom + 4, window.innerHeight - 240);
      setPos({ top, left });
    }
    setOpen((prev) => !prev);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof Node) {
        if (containerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
          return;
        }
      }
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative inline-flex">
      <button
        type="button"
        onClick={toggleOpen}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Paper surface (${activeLabel})`}
        title={`Paper: ${activeLabel}`}
        className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Layers className="h-3 w-3" aria-hidden="true" />
        <span className="hidden xl:inline">{activeLabel}</span>
      </button>
      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={popoverRef}
              role="menu"
              aria-label="Paper surface"
              style={{ top: pos.top, left: pos.left }}
              className="fixed z-[45] w-[208px] rounded-[var(--desk-radius)] border border-border bg-popover p-1 text-popover-foreground shadow-md"
            >
              {PAPER_SURFACE_OPTIONS.map((opt) => {
                const selected = opt.id === value;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => {
                      onSelect(opt.id);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left transition-colors hover:bg-accent ${
                      selected ? "bg-accent/70 font-medium text-foreground" : "text-popover-foreground"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs">{opt.label}</div>
                      <div className="truncate text-[10px] text-muted-foreground">{opt.gist}</div>
                    </div>
                    {selected ? <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" /> : null}
                  </button>
                );
              })}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
