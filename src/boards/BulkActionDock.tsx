import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Archive,
  CheckCircle2,
  Columns3,
  Flag,
  Loader2,
  Users,
  X,
} from "lucide-react";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import type {
  AssigneeOption,
  BoardCard,
  BoardColumn,
  BulkAssigneeMode,
  BulkCardPatch,
} from "../desk/types";
import { AssigneeRosterPanel } from "./AssigneePicker";
import { cardAssigneesList } from "./boardController";
import { PRIORITY_VALUES, readPriority } from "./boardModel";
import { QUICK_PRIORITIES } from "./CardPickers";

type ActiveSubPopover = "move" | "priority" | "assignees" | null;

type BulkActionDockProps = {
  selectedCards: readonly BoardCard[];
  columns: readonly BoardColumn[];
  roster: readonly AssigneeOption[];
  busy: boolean;
  onClear: () => void;
  onApply: (patch: BulkCardPatch, label: string, clearAfter: boolean) => void;
  onRequestComplete: () => void;
  onRequestArchive: () => void;
};

export function BulkActionDock({
  selectedCards,
  columns,
  roster,
  busy,
  onClear,
  onApply,
  onRequestComplete,
  onRequestArchive,
}: BulkActionDockProps) {
  const [subOpen, setSubOpen] = useState<ActiveSubPopover>(null);
  const [priorityDraft, setPriorityDraft] = useState("");
  const [assigneeMode, setAssigneeMode] = useState<BulkAssigneeMode>("add");
  const [assigneeDraft, setAssigneeDraft] = useState<string[]>([]);
  const dockRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Partial<Record<BulkAssigneeMode, HTMLButtonElement | null>>>({});

  const count = selectedCards.length;

  useEffect(() => {
    if (subOpen === null) {
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (dockRef.current?.contains(target)) {
        return;
      }
      setSubOpen(null);
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [subOpen]);

  useDismissLayer(
    "bulk-action-dock-popover",
    DISMISS_PRIORITY.boardOverlay,
    subOpen !== null,
    () => setSubOpen(null),
    { occludesWebview: true },
  );

  const overflowCardTitle = useMemo(() => {
    if (assigneeMode !== "add" || assigneeDraft.length === 0) {
      return null;
    }
    const lowerDraft = assigneeDraft.map((s) => s.toLowerCase());
    for (const card of selectedCards) {
      const existing = cardAssigneesList(card).map((s) => s.toLowerCase());
      const merged = new Set(existing);
      for (const slug of lowerDraft) {
        merged.add(slug);
      }
      if (merged.size > 5) {
        return card.title;
      }
    }
    return null;
  }, [assigneeDraft, assigneeMode, selectedCards]);

  if (count === 0 || typeof document === "undefined") {
    return null;
  }

  const toggleSub = (target: Exclude<ActiveSubPopover, null>) => {
    setSubOpen((prev) => (prev === target ? null : target));
  };

  const parsedCustomPriority =
    priorityDraft.trim().length > 0 ? (readPriority(priorityDraft) ?? null) : null;

  const canApplyAssignees =
    assigneeMode === "clear" ||
    (assigneeDraft.length > 0 && overflowCardTitle === null);

  return createPortal(
    <div
      ref={dockRef}
      role="region"
      aria-label="Bulk actions for selected cards"
      className="fixed bottom-4 left-1/2 z-[45] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col items-center gap-2"
    >
      {subOpen === "move" ? (
        <div
          role="dialog"
          aria-label="Move selected cards to column"
          className="max-h-[50vh] w-64 overflow-y-auto rounded-[var(--desk-radius)] border border-border bg-popover p-2 text-popover-foreground shadow-xl"
        >
          <div className="mb-1.5 flex items-center justify-between px-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Move to column
            </span>
            <button
              type="button"
              aria-label="Close move menu"
              onClick={() => setSubOpen(null)}
              className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
          <div className="flex flex-col gap-1">
            {columns.map((col) => {
              const allHere = selectedCards.every((card) => card.column_id === col.id);
              return (
                <button
                  key={col.id}
                  type="button"
                  disabled={busy || allHere}
                  onClick={() => {
                    setSubOpen(null);
                    onApply(
                      { kind: "move_column", column_id: col.id },
                      `moved to ${col.name}`,
                      true,
                    );
                  }}
                  className="flex items-center justify-between gap-2 rounded-[var(--desk-radius)] px-2.5 py-1.5 text-left text-xs hover:bg-accent disabled:opacity-45"
                >
                  <span className="truncate">{col.name}</span>
                  {allHere ? (
                    <span className="shrink-0 text-[10px] text-muted-foreground">
                      Already in {col.name}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {subOpen === "priority" ? (
        <div
          role="dialog"
          aria-label="Set priority for selected cards"
          className="w-64 rounded-[var(--desk-radius)] border border-border bg-popover p-2.5 text-popover-foreground shadow-xl"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Priority
            </span>
            <button
              type="button"
              aria-label="Close priority menu"
              onClick={() => setSubOpen(null)}
              className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {QUICK_PRIORITIES.map((p) => (
              <button
                key={p}
                type="button"
                disabled={busy}
                onClick={() => {
                  setSubOpen(null);
                  onApply({ kind: "set_priority", priority: p }, `set priority P${p}`, false);
                }}
                className="rounded-[var(--desk-radius)] border border-border bg-background px-2.5 py-1 text-xs font-medium hover:bg-accent disabled:opacity-45"
              >
                P{p}
              </button>
            ))}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setSubOpen(null);
                onApply({ kind: "set_priority", priority: null }, "cleared priority", false);
              }}
              className="rounded-[var(--desk-radius)] border border-border px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-45"
            >
              Clear
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <select
              aria-label="Pick priority 1 to 99"
              value={priorityDraft}
              onChange={(e) => setPriorityDraft(e.currentTarget.value)}
              className="min-w-0 flex-1 rounded-[var(--desk-radius)] border border-border bg-background px-2 py-1 text-xs"
            >
              <option value="">Custom #…</option>
              {PRIORITY_VALUES.map((val) => (
                <option key={val} value={String(val)}>
                  P{val}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy || parsedCustomPriority === null}
              onClick={() => {
                if (parsedCustomPriority === null) {
                  return;
                }
                setSubOpen(null);
                onApply(
                  { kind: "set_priority", priority: parsedCustomPriority },
                  `set priority P${parsedCustomPriority}`,
                  false,
                );
              }}
              className="rounded-[var(--desk-radius)] bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-45"
            >
              Apply
            </button>
          </div>
        </div>
      ) : null}

      {subOpen === "assignees" ? (
        <div
          role="dialog"
          aria-label="Update assignees for selected cards"
          className="flex max-h-[65vh] w-80 max-w-[calc(100vw-2rem)] flex-col gap-2 overflow-hidden rounded-[var(--desk-radius)] border border-border bg-popover p-2.5 text-popover-foreground shadow-xl"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Assignees
            </span>
            <button
              type="button"
              aria-label="Close assignees menu"
              onClick={() => setSubOpen(null)}
              className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
          <div className="flex gap-1 rounded-[var(--desk-radius)] bg-muted/40 p-0.5" role="tablist">
            {(["add", "replace", "clear"] as const).map((mode, idx, allModes) => (
              <button
                key={mode}
                ref={(el) => {
                  tabRefs.current[mode] = el;
                }}
                type="button"
                role="tab"
                tabIndex={assigneeMode === mode ? 0 : -1}
                aria-selected={assigneeMode === mode}
                onClick={() => setAssigneeMode(mode)}
                onKeyDown={(e) => {
                  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") {
                    return;
                  }
                  e.preventDefault();
                  const delta = e.key === "ArrowRight" ? 1 : -1;
                  const nextIdx = (idx + delta + allModes.length) % allModes.length;
                  const nextMode = allModes[nextIdx];
                  if (nextMode) {
                    setAssigneeMode(nextMode);
                    tabRefs.current[nextMode]?.focus();
                  }
                }}
                className={`flex-1 rounded-[calc(var(--desk-radius)-2px)] px-2 py-1 text-xs font-medium capitalize transition-colors ${
                  assigneeMode === mode
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {mode === "clear" ? "Clear all" : mode}
              </button>
            ))}
          </div>
          {assigneeMode === "clear" ? (
            <p className="py-2 text-xs text-muted-foreground">
              Removes all assignees from all {count} selected card{count === 1 ? "" : "s"}.
            </p>
          ) : (
            <AssigneeRosterPanel
              roster={roster}
              selected={assigneeDraft}
              onToggle={(slug) => {
                setAssigneeDraft((prev) => {
                  const key = slug.toLowerCase();
                  if (prev.some((s) => s.toLowerCase() === key)) {
                    return prev.filter((s) => s.toLowerCase() !== key);
                  }
                  if (prev.length >= 5) {
                    return prev;
                  }
                  return [...prev, slug];
                });
              }}
            />
          )}
          {overflowCardTitle ? (
            <p
              role="alert"
              className="rounded-[var(--desk-radius)] border border-destructive/40 bg-destructive/10 px-2 py-1 text-[11px] text-destructive"
            >
              Cannot add: &ldquo;{overflowCardTitle}&rdquo; would exceed 5 assignees.
            </p>
          ) : null}
          <button
            type="button"
            disabled={busy || !canApplyAssignees}
            onClick={() => {
              setSubOpen(null);
              const payloadAssignees = assigneeMode === "clear" ? [] : assigneeDraft;
              const desc =
                assigneeMode === "clear"
                  ? "cleared assignees"
                  : assigneeMode === "replace"
                    ? "replaced assignees"
                    : "added assignees";
              onApply(
                { kind: "update_assignees", mode: assigneeMode, assignees: payloadAssignees },
                desc,
                false,
              );
            }}
            className="w-full rounded-[var(--desk-radius)] bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-45"
          >
            Apply to {count} card{count === 1 ? "" : "s"}
          </button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5 rounded-[var(--desk-radius)] border border-border bg-card/95 px-2.5 py-2 text-xs text-foreground shadow-xl backdrop-blur">
        <span className="inline-flex items-center gap-1.5 rounded-[var(--desk-radius)] bg-primary/15 px-2 py-1 font-medium text-primary tabular-nums">
          {busy ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
          {count} selected
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={() => toggleSub("move")}
          className="inline-flex items-center gap-1 rounded-[var(--desk-radius)] border border-border px-2.5 py-1 hover:bg-accent disabled:opacity-45"
        >
          <Columns3 size={13} aria-hidden="true" />
          Move
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => toggleSub("priority")}
          className="inline-flex items-center gap-1 rounded-[var(--desk-radius)] border border-border px-2.5 py-1 hover:bg-accent disabled:opacity-45"
        >
          <Flag size={13} aria-hidden="true" />
          Priority
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => toggleSub("assignees")}
          className="inline-flex items-center gap-1 rounded-[var(--desk-radius)] border border-border px-2.5 py-1 hover:bg-accent disabled:opacity-45"
        >
          <Users size={13} aria-hidden="true" />
          Assignees
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onRequestComplete}
          className="inline-flex items-center gap-1 rounded-[var(--desk-radius)] border border-border px-2.5 py-1 hover:bg-accent disabled:opacity-45"
        >
          <CheckCircle2 size={13} aria-hidden="true" />
          Complete
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onRequestArchive}
          className="inline-flex items-center gap-1 rounded-[var(--desk-radius)] border border-destructive/40 px-2.5 py-1 text-destructive hover:bg-destructive/10 disabled:opacity-45"
        >
          <Archive size={13} aria-hidden="true" />
          Archive
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onClear}
          className="inline-flex items-center gap-1 rounded-[var(--desk-radius)] px-2 py-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-45"
          aria-label="Clear selection"
        >
          <X size={13} aria-hidden="true" />
          <span className="hidden sm:inline">Esc</span>
        </button>
      </div>
    </div>,
    document.body,
  );
}
