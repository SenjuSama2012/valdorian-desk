import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, ChevronLeft, ChevronRight, Moon, Save, X } from "lucide-react";
import { isoDate } from "@/calendar/calendarModel";
import { useDeskToast } from "@/components/ui/toast";
import { errorMessage, useDesk, type BoardCard, type FocusLineRecord } from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import {
  filterTodaySittings,
  focusModeOption,
  readSittingHistory,
  writeTodayQueue,
} from "./focusModel";

type ShutdownRitualModalProps = {
  open: boolean;
  onClose: () => void;
  lines: readonly FocusLineRecord[];
  allCards: readonly BoardCard[];
  todayQueueIds: readonly number[];
  onQueueUpdated: (nextIds: number[]) => void;
};

export function ShutdownRitualModal({
  open,
  onClose,
  lines,
  allCards,
  todayQueueIds,
  onQueueUpdated,
}: ShutdownRitualModalProps) {
  const desk = useDesk();
  const { pushToast } = useDeskToast();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [reflection, setReflection] = useState("");
  const [queueCleaned, setQueueCleaned] = useState(false);
  const [saving, setSaving] = useState(false);

  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const handleClose = useCallback(() => {
    setStep(1);
    setQueueCleaned(false);
    onClose();
  }, [onClose]);

  useDismissLayer("focus-shutdown-ritual", DISMISS_PRIORITY.blockingModal, open, handleClose, {
    occludesWebview: true,
  });

  useEffect(() => {
    if (open) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      closeBtnRef.current?.focus();
    } else if (previousFocusRef.current) {
      previousFocusRef.current.focus();
      previousFocusRef.current = null;
    }
  }, [open]);

  const todayIso = isoDate(new Date());
  const todaySittings = useMemo(() => {
    if (!open) return [];
    return filterTodaySittings(readSittingHistory(), todayIso).filter((s) => s.mode !== "break");
  }, [open, todayIso]);

  const totalMinutes = useMemo(
    () => todaySittings.reduce((sum, s) => sum + s.durationMin, 0),
    [todaySittings],
  );

  const doneLines = useMemo(() => lines.filter((l) => l.done), [lines]);
  const openLines = useMemo(() => lines.filter((l) => !l.done), [lines]);

  const queuePartition = useMemo(() => {
    const byId = new Map<number, BoardCard>();
    for (const card of allCards) {
      byId.set(card.id, card);
    }
    const completedCards: BoardCard[] = [];
    const openCards: BoardCard[] = [];
    const remainingIds: number[] = [];
    for (const id of todayQueueIds) {
      const card = byId.get(id);
      if (!card || card.archived_at !== null) {
        continue;
      }
      if (card.completed_at !== null) {
        completedCards.push(card);
      } else {
        openCards.push(card);
        remainingIds.push(id);
      }
    }
    return { completedCards, openCards, remainingIds };
  }, [allCards, todayQueueIds]);

  const summaryMarkdown = useMemo(() => {
    const out: string[] = [
      `## Daily Shutdown — ${todayIso}`,
      "",
      `- **Focused:** ${totalMinutes}m across ${todaySittings.length} sitting${todaySittings.length === 1 ? "" : "s"}`,
      `- **Focus Sheet:** ${doneLines.length} completed, ${openLines.length} carried forward`,
      `- **Board Queue:** ${queuePartition.completedCards.length} completed, ${queuePartition.openCards.length} carried forward`,
    ];
    if (doneLines.length > 0) {
      out.push("", "### Completed Today");
      for (const line of doneLines) {
        out.push(`- [x] ${line.text}`);
      }
    }
    if (openLines.length > 0) {
      out.push("", "### Carried Forward");
      for (const line of openLines) {
        out.push(`- [ ] ${line.text}`);
      }
    }
    if (reflection.trim().length > 0) {
      out.push("", "### Reflection", reflection.trim());
    }
    return out.join("\n");
  }, [todayIso, totalMinutes, todaySittings.length, doneLines, openLines, queuePartition, reflection]);

  function clearCompletedQueueItems() {
    writeTodayQueue(queuePartition.remainingIds);
    onQueueUpdated(queuePartition.remainingIds);
    setQueueCleaned(true);
    pushToast(
      `Cleared ${queuePartition.completedCards.length} completed card${
        queuePartition.completedCards.length === 1 ? "" : "s"
      } from Today's Queue; carried ${queuePartition.openCards.length} forward.`,
      "success",
    );
  }

  async function saveSummaryAndFinish() {
    if (saving) return;
    setSaving(true);
    try {
      if (!queueCleaned && queuePartition.completedCards.length > 0) {
        writeTodayQueue(queuePartition.remainingIds);
        onQueueUpdated(queuePartition.remainingIds);
      }
      const vaults = await desk.vaultListMounted().catch(() => []);
      const writable = vaults.find((v) => !v.read_only);
      if (writable) {
        const relPath = `daily/${todayIso}.md`;
        let nextBody = summaryMarkdown;
        try {
          const existing = await desk.vaultReadNote(writable.id, relPath);
          nextBody = `${existing.body.trimEnd()}\n\n---\n\n${summaryMarkdown}`;
        } catch {
          // Daily note does not exist yet; create fresh body.
        }
        await desk.vaultWriteNote(writable.id, relPath, nextBody);
        pushToast(`Appended daily shutdown summary to ${writable.name}/${relPath}.`, "success");
      } else {
        await desk.saveDraftMeta(
          null,
          `Daily Shutdown ${todayIso}`,
          summaryMarkdown,
          "Daily",
          ["shutdown", "focus"],
        );
        pushToast("Saved daily shutdown summary as a Lyceum draft.", "success");
      }
      setReflection("");
      handleClose();
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return null;
  }

  const modal = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          handleClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Daily Shutdown Ritual"
        className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-[var(--desk-radius)] border border-border bg-card shadow-2xl"
      >
        <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <Moon size={15} className="text-primary" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-foreground">
              Shutdown Ritual · Step {step} of 3
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            aria-label="Close Shutdown Ritual"
            onClick={handleClose}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {step === 1 ? (
            <div className="space-y-3">
              <p className="text-muted-foreground">
                Review today&apos;s focus sittings ({todayIso}):
              </p>
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded border border-border bg-background/60 p-2.5">
                  <div className="text-[10px] text-muted-foreground">Focused</div>
                  <div className="text-base font-semibold text-foreground">{totalMinutes}m</div>
                </div>
                <div className="rounded border border-border bg-background/60 p-2.5">
                  <div className="text-[10px] text-muted-foreground">Sittings</div>
                  <div className="text-base font-semibold text-foreground">
                    {todaySittings.length}
                  </div>
                </div>
                <div className="rounded border border-border bg-background/60 p-2.5">
                  <div className="text-[10px] text-muted-foreground">Lines Done</div>
                  <div className="text-base font-semibold text-foreground">
                    {doneLines.length} / {lines.length}
                  </div>
                </div>
              </div>
              {todaySittings.length === 0 ? (
                <p className="rounded border border-border/70 bg-background/40 px-3 py-2 text-[11px] text-muted-foreground">
                  No completed timer sittings logged today yet.
                </p>
              ) : (
                <ul className="max-h-48 space-y-1 overflow-y-auto">
                  {todaySittings.map((s) => (
                    <li
                      key={s.id}
                      className="flex items-center justify-between rounded border border-border/70 bg-background/50 px-2.5 py-1.5 text-[11px]"
                    >
                      <span className="truncate font-medium text-foreground">
                        {s.label || focusModeOption(s.mode).label}
                      </span>
                      <span className="font-mono text-muted-foreground">{s.durationMin}m</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : step === 2 ? (
            <div className="space-y-3">
              <p className="text-muted-foreground">
                Clear completed cards from Today&apos;s Queue and carry open ones forward to
                tomorrow:
              </p>
              <div className="space-y-2">
                <div className="rounded border border-border/80 bg-background/50 p-3">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="font-semibold text-foreground">
                      Completed in Queue ({queuePartition.completedCards.length})
                    </span>
                    {queuePartition.completedCards.length > 0 && !queueCleaned ? (
                      <button
                        type="button"
                        onClick={clearCompletedQueueItems}
                        className="inline-flex items-center gap-1 rounded border border-primary bg-primary/15 px-2 py-0.5 text-[11px] font-medium hover:bg-primary/25"
                      >
                        <CheckCircle2 size={11} aria-hidden="true" />
                        Clear Completed
                      </button>
                    ) : null}
                  </div>
                  {queuePartition.completedCards.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground">
                      No completed cards waiting in Today&apos;s Queue.
                    </p>
                  ) : (
                    <ul className="space-y-1 text-[11px] text-muted-foreground">
                      {queuePartition.completedCards.map((c) => (
                        <li key={c.id} className="truncate line-through">
                          {c.title}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="rounded border border-border/80 bg-background/50 p-3">
                  <div className="mb-1.5 font-semibold text-foreground">
                    Carried Forward ({queuePartition.openCards.length})
                  </div>
                  {queuePartition.openCards.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground">
                      Today&apos;s Queue is clear.
                    </p>
                  ) : (
                    <ul className="space-y-1 text-[11px] text-foreground">
                      {queuePartition.openCards.map((c) => (
                        <li key={c.id} className="truncate">
                          • {c.title}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="font-medium text-foreground">
                  Closing Reflection (optional)
                </span>
                <textarea
                  rows={3}
                  value={reflection}
                  onChange={(e) => setReflection(e.currentTarget.value)}
                  placeholder="What went well? What is the single most important thing tomorrow morning?"
                  className="w-full rounded border border-border bg-background px-2.5 py-2 text-xs text-foreground outline-none focus:border-primary"
                />
              </label>
              <div className="space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Daily Summary Preview
                </div>
                <pre className="max-h-44 overflow-y-auto whitespace-pre-wrap rounded border border-border bg-background/70 p-2.5 font-mono text-[11px] text-foreground">
                  {summaryMarkdown}
                </pre>
              </div>
            </div>
          )}
        </div>

        <footer className="flex items-center justify-between border-t border-border px-4 py-3 text-xs">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
            className="inline-flex items-center gap-1 rounded border border-border bg-background px-2.5 py-1.5 font-medium hover:bg-accent disabled:opacity-40"
          >
            <ChevronLeft size={12} aria-hidden="true" />
            Back
          </button>

          {step < 3 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
              className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 font-medium text-primary-foreground hover:opacity-90"
            >
              Next
              <ChevronRight size={12} aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveSummaryAndFinish()}
              className="inline-flex items-center gap-1.5 rounded bg-primary px-3 py-1.5 font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              <Save size={12} aria-hidden="true" />
              {saving ? "Saving…" : "Save Summary & Close"}
            </button>
          )}
        </footer>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
}
