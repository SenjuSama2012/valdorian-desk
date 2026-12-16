import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bot, Check, FolderPlus, Loader2, Plus, Sparkles, Square, X } from "lucide-react";
import { BoardTargetPicker, createBoardCardWithDescription } from "@/boards/BoardTargetPicker";
import { useDeskToast } from "@/components/ui/toast";
import { useTurnTarget, type TurnTarget } from "@/conclave/turnRegistry";
import {
  errorMessage,
  useDesk,
  type AgentSummary,
  type BoardCard,
  type BoardGroup,
  type BoardRecord,
  type FocusLineRecord,
} from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { buildPlanDayPrompt, parsePlanSuggestions, type PlanSuggestion } from "./planDayModel";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

type PlanDayModalProps = {
  open: boolean;
  onClose: () => void;
  lines: readonly FocusLineRecord[];
  cards: readonly BoardCard[];
  boards: readonly BoardRecord[];
  boardGroups: readonly BoardGroup[];
  onFocusLineAdded: (created: FocusLineRecord) => void;
  onBoardCardAdded: () => void;
};

export function PlanDayModal({
  open,
  onClose,
  lines,
  cards,
  boards,
  boardGroups,
  onFocusLineAdded,
  onBoardCardAdded,
}: PlanDayModalProps) {
  const desk = useDesk();
  const { pushToast } = useDeskToast();

  const [agents, setAgents] = useState<AgentSummary[]>([]);
  const [agentsLoading, setAgentsLoading] = useState(false);
  const [selectedAgentId, setSelectedAgentId] = useState<number | null>(null);
  const [threadId, setThreadId] = useState<number | null>(null);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [userGoal, setUserGoal] = useState("");
  const [rawReply, setRawReply] = useState<string | null>(null);
  const [hasRequestedPlan, setHasRequestedPlan] = useState(false);

  const [addingFocusId, setAddingFocusId] = useState<string | null>(null);
  const [addedFocusIds, setAddedFocusIds] = useState<ReadonlySet<string>>(() => new Set());
  const [pickingBoardId, setPickingBoardId] = useState<string | null>(null);
  const [addingBoardId, setAddingBoardId] = useState<string | null>(null);
  const [addedBoardIds, setAddedBoardIds] = useState<ReadonlySet<string>>(() => new Set());
  const [actionError, setActionError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const lastFetchedRevisionRef = useRef<number>(0);

  const target = useMemo<TurnTarget | null>(
    () => (threadId !== null ? { kind: "drawer", id: threadId } : null),
    [threadId],
  );
  const { turn, revision, send, cancel, clearError } = useTurnTarget(target);
  const isRunning = turn?.busy === true;

  const handleClose = useCallback(() => {
    if (isRunning) {
      void cancel();
    }
    onClose();
  }, [cancel, isRunning, onClose]);

  useDismissLayer("focus-plan-day-modal", DISMISS_PRIORITY.blockingModal, open, handleClose, {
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

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") {
        return;
      }
      const dialog = dialogRef.current;
      if (!dialog) {
        return;
      }
      const focusables = Array.from(
        dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((el) => el.tabIndex !== -1 && !el.hasAttribute("disabled"));
      if (focusables.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) {
        return;
      }
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !(active instanceof Node) || !dialog.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !(active instanceof Node) || !dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  // Load registered Hermes agents on open
  useEffect(() => {
    if (!open) {
      return;
    }
    let cancelled = false;
    setAgentsLoading(true);
    setThreadError(null);
    desk
      .listAgents()
      .then((list) => {
        if (cancelled) {
          return;
        }
        setAgents(list);
        setSelectedAgentId((current) => {
          if (current !== null && list.some((a) => a.id === current)) {
            return current;
          }
          return list[0]?.id ?? null;
        });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setThreadError(sanitizeDiagnosticsText(errorMessage(err)));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setAgentsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [desk, open]);

  // Open isolated scoped thread ("focus", "focus-plan", agentId)
  useEffect(() => {
    if (!open || selectedAgentId === null) {
      setThreadId(null);
      return;
    }
    let cancelled = false;
    setThreadError(null);
    desk
      .openScopedThread("focus", "focus-plan", selectedAgentId)
      .then((thread) => {
        if (!cancelled) {
          setThreadId(thread.id);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setThreadId(null);
          setThreadError(sanitizeDiagnosticsText(errorMessage(err)));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [desk, open, selectedAgentId]);

  // Fetch final assistant reply when the scoped turn finishes
  useEffect(() => {
    if (!open || threadId === null || !hasRequestedPlan || isRunning) {
      return;
    }
    if (revision === lastFetchedRevisionRef.current && rawReply !== null) {
      return;
    }
    lastFetchedRevisionRef.current = revision;
    let cancelled = false;
    desk
      .scopedMessages(threadId)
      .then((messages) => {
        if (cancelled) {
          return;
        }
        const latestAssistant = [...messages]
          .reverse()
          .find((msg) => msg.role !== "user" && msg.content.trim().length > 0);
        if (latestAssistant) {
          setRawReply(latestAssistant.content);
        } else if (turn?.live && turn.live.trim().length > 0) {
          setRawReply(turn.live);
        }
      })
      .catch(() => {
        if (!cancelled && turn?.live && turn.live.trim().length > 0) {
          setRawReply(turn.live);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [desk, hasRequestedPlan, isRunning, open, rawReply, revision, threadId, turn?.live]);

  const selectedAgent = useMemo(
    () => agents.find((a) => a.id === selectedAgentId) ?? null,
    [agents, selectedAgentId],
  );

  const suggestions = useMemo<PlanSuggestion[]>(
    () => (rawReply ? parsePlanSuggestions(rawReply) : []),
    [rawReply],
  );

  const openLinesCount = useMemo(() => lines.filter((l) => !l.done).length, [lines]);

  async function handleGeneratePlan() {
    if (selectedAgent === null || threadId === null || isRunning) {
      return;
    }
    clearError();
    setActionError(null);
    setRawReply(null);
    setAddedFocusIds(new Set());
    setAddedBoardIds(new Set());
    setPickingBoardId(null);
    setHasRequestedPlan(true);

    const prompt = buildPlanDayPrompt(lines, cards, userGoal);
    const result = await send({
      kind: "drawer",
      text: prompt,
      label: "Plan Day",
      speaker: selectedAgent.name,
    });
    if (!result.ok && result.error) {
      setActionError(sanitizeDiagnosticsText(result.error));
    }
  }

  async function handleAddToFocus(item: PlanSuggestion) {
    if (addingFocusId !== null || addedFocusIds.has(item.id)) {
      return;
    }
    setAddingFocusId(item.id);
    setActionError(null);
    try {
      const created = await desk.addFocusLine(item.title);
      onFocusLineAdded(created);
      setAddedFocusIds((prev) => {
        const next = new Set(prev);
        next.add(item.id);
        return next;
      });
      pushToast(`Added "${item.title}" to Focus.`, "success");
    } catch (err: unknown) {
      const msg = sanitizeDiagnosticsText(errorMessage(err));
      setActionError(msg);
      pushToast(msg, "error");
    } finally {
      setAddingFocusId(null);
    }
  }

  async function handleAddToBoard(
    item: PlanSuggestion,
    boardId: number,
    columnId: number,
    boardName: string,
  ) {
    if (addingBoardId !== null || addedBoardIds.has(item.id)) {
      return;
    }
    setAddingBoardId(item.id);
    setActionError(null);
    try {
      await createBoardCardWithDescription(
        desk,
        boardId,
        columnId,
        item.title,
        item.note ?? undefined,
      );
      onBoardCardAdded();
      setAddedBoardIds((prev) => {
        const next = new Set(prev);
        next.add(item.id);
        return next;
      });
      setPickingBoardId(null);
      pushToast(`Added "${item.title}" to ${boardName}.`, "success");
    } catch (err: unknown) {
      const msg = sanitizeDiagnosticsText(errorMessage(err));
      setActionError(msg);
      pushToast(msg, "error");
    } finally {
      setAddingBoardId(null);
    }
  }

  if (!open || typeof document === "undefined") {
    return null;
  }

  const displayError = actionError ?? threadError ?? turn?.error ?? null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          handleClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Plan Day with Agent"
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-[var(--desk-radius)] border border-border bg-card shadow-2xl"
      >
        <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <Sparkles size={15} className="text-primary" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-foreground">Plan Day with Agent</h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            aria-label="Close Plan Day modal"
            onClick={handleClose}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-xs">
          <p className="text-muted-foreground">
            Sends your {openLinesCount} open Focus line{openLinesCount === 1 ? "" : "s"} and
            today&apos;s dated board cards inside a fenced untrusted-context block to a registered
            Hermes agent. Review each suggestion before adding it to Focus or a Board.
          </p>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-foreground">Hermes Agent</span>
              <select
                aria-label="Choose Hermes agent for day plan"
                value={selectedAgentId ?? ""}
                disabled={agentsLoading || isRunning || agents.length === 0}
                onChange={(event) => {
                  const next = Number(event.currentTarget.value);
                  if (Number.isInteger(next)) {
                    setSelectedAgentId(next);
                  }
                }}
                className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground outline-none focus:border-primary disabled:opacity-50"
              >
                {agentsLoading ? (
                  <option value="">Loading agents…</option>
                ) : agents.length === 0 ? (
                  <option value="">No registered agents</option>
                ) : (
                  agents.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.name}
                      {agent.role ? ` — ${agent.role}` : ""}
                    </option>
                  ))
                )}
              </select>
            </label>

            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-foreground">
                Focus priority (optional)
              </span>
              <input
                type="text"
                value={userGoal}
                disabled={isRunning}
                onChange={(event) => setUserGoal(event.target.value)}
                placeholder="e.g. Protect deep work before noon…"
                className="w-full rounded border border-border bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-primary disabled:opacity-50"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isRunning ? (
              <button
                type="button"
                disabled={selectedAgent === null || threadId === null || agentsLoading}
                onClick={() => void handleGeneratePlan()}
                className="inline-flex items-center gap-1.5 rounded bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
              >
                <Bot size={13} aria-hidden="true" />
                {rawReply ? "Regenerate Plan" : "Generate Plan"}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void cancel()}
                className="inline-flex items-center gap-1.5 rounded border border-destructive/50 bg-destructive/10 px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Square size={12} aria-hidden="true" />
                Stop
              </button>
            )}
            {isRunning ? (
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                {selectedAgent?.name ?? "Hermes"} is planning your day…
              </span>
            ) : null}
          </div>

          {displayError ? (
            <div
              role="alert"
              className="rounded border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {displayError}
            </div>
          ) : null}

          {isRunning && turn?.live ? (
            <div className="rounded border border-border bg-background/60 p-3">
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Live Draft
              </div>
              <p className="whitespace-pre-wrap text-[11px] leading-relaxed text-muted-foreground">
                {turn.live}
              </p>
            </div>
          ) : null}

          {!isRunning && rawReply !== null ? (
            suggestions.length > 0 ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <span>Suggested Tasks</span>
                  <span>{suggestions.length}</span>
                </div>
                <ul className="space-y-1.5">
                  {suggestions.map((item) => {
                    const addedFocus = addedFocusIds.has(item.id);
                    const addedBoard = addedBoardIds.has(item.id);
                    const busyFocus = addingFocusId === item.id;
                    const busyBoard = addingBoardId === item.id;
                    const showBoardPicker = pickingBoardId === item.id;
                    return (
                      <li
                        key={item.id}
                        className="space-y-2 rounded border border-border bg-background/70 p-2.5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <p className="font-medium text-foreground">{item.title}</p>
                            {item.note ? (
                              <p className="text-[11px] text-muted-foreground">{item.note}</p>
                            ) : null}
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              disabled={addedFocus || busyFocus}
                              onClick={() => void handleAddToFocus(item)}
                              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-medium hover:bg-accent disabled:opacity-50"
                            >
                              {addedFocus ? (
                                <>
                                  <Check size={11} className="text-primary" aria-hidden="true" />
                                  In Focus
                                </>
                              ) : (
                                <>
                                  <Plus size={11} aria-hidden="true" />
                                  Add to Focus
                                </>
                              )}
                            </button>
                            {boards.length > 0 ? (
                              <button
                                type="button"
                                disabled={addedBoard || busyBoard}
                                onClick={() =>
                                  setPickingBoardId((cur) => (cur === item.id ? null : item.id))
                                }
                                className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-medium hover:bg-accent disabled:opacity-50"
                              >
                                {addedBoard ? (
                                  <>
                                    <Check size={11} className="text-primary" aria-hidden="true" />
                                    On Board
                                  </>
                                ) : (
                                  <>
                                    <FolderPlus size={11} aria-hidden="true" />
                                    Add to Board
                                  </>
                                )}
                              </button>
                            ) : null}
                          </div>
                        </div>
                        {showBoardPicker && !addedBoard ? (
                          <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2">
                            <BoardTargetPicker
                              boards={boards}
                              groups={boardGroups}
                              layout="inline"
                              submitting={busyBoard}
                              boardAriaLabel={`Target board for ${item.title}`}
                              columnAriaLabel={`Target column for ${item.title}`}
                              submitLabel="Add"
                              onSubmit={(boardId, columnId, boardName) =>
                                handleAddToBoard(item, boardId, columnId, boardName)
                              }
                              onError={(msg) => setActionError(`Could not load columns: ${msg}`)}
                            />
                            <button
                              type="button"
                              onClick={() => setPickingBoardId(null)}
                              className="rounded border border-border px-2 py-1 text-[11px] hover:bg-accent"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : (
              <div className="rounded border border-border bg-background/60 p-3 text-muted-foreground">
                No structured task suggestions could be parsed from the reply. Try regenerating with
                a clearer goal.
              </div>
            )
          ) : null}
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-border px-4 py-2.5 text-xs">
          <button
            type="button"
            onClick={handleClose}
            className="rounded border border-border bg-background px-3 py-1.5 font-medium hover:bg-accent"
          >
            Close
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
