import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Palette } from "lucide-react";
import type { ColumnAccentId, ColumnAccentToken } from "@/desk/types";
import {
  COLUMN_ACCENT_OPTIONS,
  columnAccentLabel,
  normalizeColumnAccentId,
} from "./columnAccents";

export interface ColumnAccentPopoverProps {
  columnName: string;
  accent: ColumnAccentToken | null;
  onSelect: (next: ColumnAccentId) => void;
}

/**
 * Portaled non-modal popover (z-[45], strictly below z-50 modals) picking one of the
 * 9 allowlisted semantic board column accents with visible labels and active checkmarks.
 */
export function ColumnAccentPopover({
  columnName,
  accent,
  onSelect,
}: ColumnAccentPopoverProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const activeId = normalizeColumnAccentId(accent);

  const toggleOpen = () => {
    if (!open && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const left = Math.max(8, Math.min(rect.right - 168, window.innerWidth - 176));
      const top = Math.min(rect.bottom + 4, window.innerHeight - 280);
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
        onClick={(e) => {
          e.stopPropagation();
          toggleOpen();
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Accent color for ${columnName} (${columnAccentLabel(accent)})`}
        title={`Accent: ${columnAccentLabel(accent)}`}
        className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Palette className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={popoverRef}
              role="menu"
              aria-label={`Accent color for ${columnName}`}
              style={{ top: pos.top, left: pos.left }}
              className="fixed z-[45] w-[168px] rounded-[var(--desk-radius)] border border-border bg-popover p-1 text-popover-foreground shadow-md"
            >
              {COLUMN_ACCENT_OPTIONS.map((opt) => {
                const selected = opt.id === activeId;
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
                    className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent ${
                      selected ? "bg-accent/70 font-medium text-foreground" : "text-popover-foreground"
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className={`h-2.5 w-2.5 rounded-full ${opt.dotClass}`}
                      />
                      <span>{opt.label}</span>
                    </span>
                    {selected ? <Check className="h-3.5 w-3.5 text-primary" aria-hidden="true" /> : null}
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
