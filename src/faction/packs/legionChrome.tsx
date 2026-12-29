import {
  BookOpen,
  Calendar,
  Compass,
  Flame,
  KanbanSquare,
  MessageSquare,
  PenTool,
  Shield,
  Sparkles,
} from "lucide-react";
import type { CoatSeat } from "@/coats";
import type { ComponentType } from "react";

export function LegionDivider({ className = "" }: { className?: string }) {
  return (
    <div
      className={`pointer-events-none flex w-full items-center gap-3 text-[var(--desk-ornament,var(--desk-gold))] select-none ${className}`}
      aria-hidden="true"
    >
      <span className="h-[1px] flex-1 bg-gradient-to-r from-transparent to-[var(--desk-ornament,var(--desk-gold))]" />
      <span className="h-1.5 w-1.5 rotate-45 bg-current opacity-80" />
      <span className="h-[1px] flex-1 bg-gradient-to-l from-transparent to-[var(--desk-ornament,var(--desk-gold))]" />
    </div>
  );
}

export function LegionCorners() {
  const cls =
    "pointer-events-none absolute z-10 h-3 w-3 border-[var(--desk-ornament,var(--desk-gold))] opacity-70";
  return (
    <>
      <span aria-hidden="true" className={`${cls} top-1 left-1 border-t border-l`} />
      <span aria-hidden="true" className={`${cls} top-1 right-1 border-t border-r`} />
      <span aria-hidden="true" className={`${cls} bottom-1 left-1 border-b border-l`} />
      <span aria-hidden="true" className={`${cls} bottom-1 right-1 border-b border-r`} />
    </>
  );
}

export function LegionMastheadOrnament({
  side,
  className = "h-4 w-12 shrink-0",
}: {
  side: "left" | "right";
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={`flex items-center gap-1.5 text-[var(--desk-ornament,var(--desk-gold))] ${
        side === "right" ? "flex-row-reverse" : ""
      } ${className}`}
    >
      <span className="h-[1px] flex-1 bg-current opacity-60" />
      <span className="h-1.5 w-1.5 rotate-45 bg-current opacity-85" />
    </div>
  );
}

export function LegionBookmark() {
  return (
    <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none" aria-hidden="true">
      <path
        d="M2.5 1.5 H11.5 V12.5 L7 15 L2.5 12.5 Z"
        fill="var(--desk-cloth)"
        fillOpacity="0.92"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <circle cx="7" cy="6.5" r="1.5" fill="var(--desk-cloth-ink)" />
    </svg>
  );
}

export function createLegionEmblem(variant: "shield" | "flame" | "spark"): ComponentType<{ className?: string }> {
  const Icon = variant === "flame" ? Flame : variant === "spark" ? Sparkles : Shield;
  return function LegionEmblem({ className }: { className?: string }) {
    return <Icon className={className} size={16} strokeWidth={1.6} aria-hidden="true" />;
  };
}

export const DEFAULT_LEGION_ROOM_ICONS: Record<CoatSeat, ComponentType<{ className?: string }>> = {
  home: (p) => <Shield {...p} size={16} strokeWidth={1.6} aria-hidden="true" />,
  focus: (p) => <Compass {...p} size={16} strokeWidth={1.6} aria-hidden="true" />,
  boards: (p) => <KanbanSquare {...p} size={16} strokeWidth={1.6} aria-hidden="true" />,
  "writing-desk": (p) => <PenTool {...p} size={16} strokeWidth={1.6} aria-hidden="true" />,
  library: (p) => <BookOpen {...p} size={16} strokeWidth={1.6} aria-hidden="true" />,
  chat: (p) => <MessageSquare {...p} size={16} strokeWidth={1.6} aria-hidden="true" />,
  calendar: (p) => <Calendar {...p} size={16} strokeWidth={1.6} aria-hidden="true" />,
};
