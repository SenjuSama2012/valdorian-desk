import {
  CalendarDays,
  Columns2,
  Globe,
  PanelLeft,
  PanelRight,
  Search,
} from "lucide-react";
import type { WorkspacePreset } from "./lyceumModel";

export type LyceumToolbarProps = {
  lyceumLabel: string;
  custodes: boolean;
  leftOpen: boolean;
  rightOpen: boolean;
  researchOpen: boolean;
  paneCount: number;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onApplyPreset: (preset: WorkspacePreset) => void;
  onOpenQuickSwitcher: () => void;
  onOpenDailyNote: () => void;
  onSplitPane: () => void;
  onToggleResearch: () => void;
};

export function LyceumToolbar({
  lyceumLabel,
  custodes,
  leftOpen,
  rightOpen,
  researchOpen,
  paneCount,
  onToggleLeft,
  onToggleRight,
  onApplyPreset,
  onOpenQuickSwitcher,
  onOpenDailyNote,
  onSplitPane,
  onToggleResearch,
}: LyceumToolbarProps) {
  return (
    <div
      className={`relative flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card/85 px-3 py-2 text-xs ${
        custodes ? "custodes-framed" : ""
      }`}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          aria-label="Toggle left sidebar"
          aria-pressed={leftOpen}
          onClick={onToggleLeft}
          className="rounded border border-border bg-background p-1.5 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <PanelLeft size={13} aria-hidden="true" />
        </button>
        <span className={`font-semibold ${custodes ? "custodes-masthead text-sm" : ""}`}>
          {lyceumLabel}
        </span>
        <div
          className="hidden items-center gap-1 pl-2 sm:inline-flex"
          role="group"
          aria-label="Workspace presets"
        >
          <button
            type="button"
            onClick={() => onApplyPreset("solo")}
            className="rounded border border-border bg-background px-2 py-0.5 hover:bg-accent"
          >
            Solo Deep Write
          </button>
          <button
            type="button"
            onClick={() => onApplyPreset("research-draft")}
            className="rounded border border-border bg-background px-2 py-0.5 hover:bg-accent"
          >
            Research + Draft
          </button>
          <button
            type="button"
            onClick={() => onApplyPreset("wiki-coauthor")}
            className="rounded border border-border bg-background px-2 py-0.5 hover:bg-accent"
          >
            Wiki + Co-Author
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenQuickSwitcher}
          className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 hover:bg-accent"
        >
          <Search size={12} aria-hidden="true" />
          <span>Quick Switch</span>
          <kbd className="hidden rounded border border-border px-1 font-mono text-[10px] text-muted-foreground md:inline">
            Ctrl+O
          </kbd>
        </button>
        <button
          type="button"
          onClick={onOpenDailyNote}
          className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 hover:bg-accent"
        >
          <CalendarDays size={12} aria-hidden="true" />
          Daily Note
        </button>
        <button
          type="button"
          disabled={paneCount >= 3}
          onClick={onSplitPane}
          className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 hover:bg-accent disabled:opacity-40"
        >
          <Columns2 size={12} aria-hidden="true" />
          Split ({paneCount}/3)
        </button>
        <button
          type="button"
          aria-pressed={researchOpen}
          onClick={onToggleResearch}
          className={`inline-flex items-center gap-1 rounded border px-2 py-1 ${
            researchOpen
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-background hover:bg-accent"
          }`}
        >
          <Globe size={12} aria-hidden="true" />
          Research
        </button>
        <button
          type="button"
          aria-label="Toggle right inspector"
          aria-pressed={rightOpen}
          onClick={onToggleRight}
          className="rounded border border-border bg-background p-1.5 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <PanelRight size={13} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
