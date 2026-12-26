import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useDeskToast } from "@/components/ui/toast";
import {
  errorMessage,
  useDesk,
  type AgentSummary,
  type MasteryItem,
  type MasteryRating,
} from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import {
  DISMISS_PRIORITY,
  isEditableTarget,
  useDismissLayer,
} from "@/hooks/use-global-shortcuts";
import { Markdown } from "@/markdown";
import {
  buildRungChallengePrompt,
  formatOfflineRungPrompt,
  resolveMasteryAgent,
  shouldAdvanceRungOnRate,
} from "./masteryModel";

type ModalTab = "drill" | "all" | "add";

const RUNG_META: Record<number, { label: string; cue: string; badgeClass: string }> = {
  1: {
    label: "1: Recall",
    cue: "Retrieve the core definition, claim, or mechanism from memory without peeking.",
    badgeClass: "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30",
  },
  2: {
    label: "2: Contrast",
    cue: "Explain how this differs from its closest cousin or common misconception.",
    badgeClass: "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30",
  },
  3: {
    label: "3: Transfer",
    cue: "Apply this principle to a fresh domain or concrete problem you haven't rehearsed.",
    badgeClass: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
  },
  4: {
    label: "4: Defend",
    cue: "Steel-man the sharpest objection to this idea, then defend or refine your thesis.",
    badgeClass: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  },
};

function rungInfo(rung: number) {
  return RUNG_META[rung] ?? RUNG_META[1];
}

export function MasteryDrillModal() {
  const desk = useDesk();
  const { pushToast } = useDeskToast();

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<ModalTab>("drill");
  const [loading, setLoading] = useState(false);
  const [dueItems, setDueItems] = useState<MasteryItem[]>([]);
  const [allItems, setAllItems] = useState<MasteryItem[]>([]);
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState<number | null>(null);

  // Active drill item state
  const [activeDrillItem, setActiveDrillItem] = useState<MasteryItem | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [advanceRung, setAdvanceRung] = useState(true);
  const [submittingRating, setSubmittingRating] = useState(false);

  // Rung 3-4 Hermes Challenge state
  const [challengeText, setChallengeText] = useState("");
  const [challengeStreaming, setChallengeStreaming] = useState(false);
  const [challengeFallback, setChallengeFallback] = useState<string | null>(null);

  // Add item form
  const [newTitle, setNewTitle] = useState("");
  const [newPrompt, setNewPrompt] = useState("");
  const [newAnswer, setNewAnswer] = useState("");
  const [newRung, setNewRung] = useState<number>(1);
  const [savingNew, setSavingNew] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const activeTurnIdRef = useRef<string | null>(null);

  const cancelActiveChallengeTurn = useCallback(() => {
    const turnId = activeTurnIdRef.current;
    if (turnId === null) {
      return;
    }
    activeTurnIdRef.current = null;
    setChallengeStreaming(false);
    void desk.cancelAgentTurn(turnId).catch(() => undefined);
  }, [desk]);

  const close = useCallback(() => {
    cancelActiveChallengeTurn();
    setConfirmDeleteId(null);
    setOpen(false);
  }, [cancelActiveChallengeTurn]);
  useEffect(() => cancelActiveChallengeTurn, [cancelActiveChallengeTurn]);
  useDismissLayer("mastery-drill-modal", DISMISS_PRIORITY.blockingModal, open, close, {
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

  const refreshItems = useCallback(async () => {
    setLoading(true);
    try {
      const nowIso = new Date().toISOString();
      const [due, all, agentList] = await Promise.all([
        desk.listDueMasteryItems(nowIso, 50),
        desk.listMasteryItems(200),
        desk.listAgents().catch((): AgentSummary[] => []),
      ]);
      setDueItems(due);
      setAllItems(all);
      setAgents(agentList);
      setSelectedAgentId((prev) => resolveMasteryAgent(agentList, prev)?.id ?? null);
      setActiveDrillItem((prev) => {
        if (prev && due.some((d) => d.id === prev.id)) {
          return due.find((d) => d.id === prev.id) ?? due[0] ?? null;
        }
        return due[0] ?? null;
      });
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    } finally {
      setLoading(false);
    }
  }, [desk, pushToast]);

  useEffect(() => {
    const onOpenEvent = () => {
      setOpen(true);
      setTab("drill");
      setRevealed(false);
      setChallengeText("");
      setChallengeFallback(null);
      void refreshItems();
    };
    window.addEventListener("valdorian:open-mastery-drill", onOpenEvent);
    return () => window.removeEventListener("valdorian:open-mastery-drill", onOpenEvent);
  }, [refreshItems]);

  const handleRate = useCallback(
    async (rating: MasteryRating) => {
      if (!activeDrillItem || submittingRating) return;
      setSubmittingRating(true);
      try {
        const shouldAdvance = shouldAdvanceRungOnRate(
          advanceRung,
          rating,
          activeDrillItem.rung,
        );
        await desk.recordMasteryReview(
          activeDrillItem.id,
          rating,
          shouldAdvance,
          new Date().toISOString(),
        );
        cancelActiveChallengeTurn();
        const remaining = dueItems.filter((i) => i.id !== activeDrillItem.id);
        setDueItems(remaining);
        setActiveDrillItem(remaining[0] ?? null);
        setRevealed(false);
        setChallengeText("");
        setChallengeFallback(null);
        void desk.listMasteryItems(200).then(setAllItems).catch(() => undefined);
      } catch (err: unknown) {
        pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
      } finally {
        setSubmittingRating(false);
      }
    },
    [activeDrillItem, advanceRung, cancelActiveChallengeTurn, desk, dueItems, pushToast, submittingRating],
  );

  // Keyboard shortcuts 1-4 for FSRS ratings while drilling
  useEffect(() => {
    if (!open || tab !== "drill" || !activeDrillItem) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || isEditableTarget(event.target)) {
        return;
      }
      if (event.key === "1") {
        event.preventDefault();
        void handleRate(1);
      } else if (event.key === "2") {
        event.preventDefault();
        void handleRate(2);
      } else if (event.key === "3") {
        event.preventDefault();
        void handleRate(3);
      } else if (event.key === "4") {
        event.preventDefault();
        void handleRate(4);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, tab, activeDrillItem, handleRate]);

  async function runRungChallenge(item: MasteryItem) {
    cancelActiveChallengeTurn();
    const agent = resolveMasteryAgent(agents, selectedAgentId);
    const offlinePrompt = formatOfflineRungPrompt(item);

    if (!agent) {
      setChallengeFallback(offlinePrompt);
      return;
    }

    const { mode, prompt } = buildRungChallengePrompt(item);
    const turnId = `mastery-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const sessionId = `mastery-drill-${item.id}-${Date.now()}`;
    activeTurnIdRef.current = turnId;
    setChallengeText("");
    setChallengeFallback(null);
    setChallengeStreaming(true);

    try {
      await desk.streamCouncilTurn(
        turnId,
        sessionId,
        agent.id,
        `Mastery Rung ${item.rung}: ${mode}`,
        prompt,
        (ev) => {
          if (ev.turn_id !== turnId || activeTurnIdRef.current !== turnId) return;
          if (ev.kind === "delta" && ev.text) {
            setChallengeText((prev) => `${prev}${ev.text}`);
          } else if (ev.kind === "error") {
            activeTurnIdRef.current = null;
            setChallengeFallback(offlinePrompt);
            setChallengeStreaming(false);
          } else if (ev.kind === "done") {
            activeTurnIdRef.current = null;
            setChallengeStreaming(false);
          }
        },
      );
      if (activeTurnIdRef.current === turnId) {
        activeTurnIdRef.current = null;
        setChallengeStreaming(false);
      }
    } catch {
      if (activeTurnIdRef.current === turnId) {
        activeTurnIdRef.current = null;
        setChallengeFallback(offlinePrompt);
        setChallengeStreaming(false);
      }
    }
  }

  async function handleAddItem(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim() || !newPrompt.trim()) return;
    setSavingNew(true);
    try {
      await desk.upsertMasteryItem({
        title: newTitle.trim(),
        prompt: newPrompt.trim(),
        referenceAnswer: newAnswer.trim(),
        sourceRef: "",
        rung: newRung,
      });
      setNewTitle("");
      setNewPrompt("");
      setNewAnswer("");
      setNewRung(1);
      pushToast("Added item to Mastery Ladder.", "success");
      await refreshItems();
      setTab("drill");
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    } finally {
      setSavingNew(false);
    }
  }

  async function handleDeleteItem(id: number) {
    try {
      await desk.deleteMasteryItem(id);
      setAllItems((prev) => prev.filter((i) => i.id !== id));
      setDueItems((prev) => prev.filter((i) => i.id !== id));
      setActiveDrillItem((prev) => (prev?.id === id ? null : prev));
      setConfirmDeleteId((prev) => (prev === id ? null : prev));
      pushToast("Deleted mastery item.", "info");
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    }
  }

  if (!open) return null;

  const activeAgent = resolveMasteryAgent(agents, selectedAgentId);

  const modal = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="4-Rung FSRS Mastery Ladder"
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-card text-foreground shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <GraduationCap size={17} className="text-primary" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold">4-Rung FSRS Mastery Ladder</h2>
              <p className="text-[11px] text-muted-foreground">
                Interleaved recall, contrast, transfer &amp; defense — press 1–4 to rate.
              </p>
            </div>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            aria-label="Close Mastery Drill Modal"
            onClick={close}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 border-b border-border bg-card/70 px-4 py-2 text-xs">
          <button
            type="button"
            onClick={() => setTab("drill")}
            className={`rounded px-2.5 py-1 font-medium ${
              tab === "drill"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-foreground"
            }`}
          >
            Due Drill ({dueItems.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("all")}
            className={`rounded px-2.5 py-1 font-medium ${
              tab === "all"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-foreground"
            }`}
          >
            All Items ({allItems.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("add")}
            className={`ml-auto inline-flex items-center gap-1 rounded px-2.5 py-1 font-medium ${
              tab === "add"
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-background hover:bg-accent"
            }`}
          >
            <Plus size={12} aria-hidden="true" />
            Add Item
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4 text-xs">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-muted-foreground">
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              <span>Loading mastery queue…</span>
            </div>
          ) : tab === "drill" ? (
            !activeDrillItem ? (
              <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
                <CheckCircle2 size={28} className="text-emerald-500" aria-hidden="true" />
                <p className="text-sm font-semibold text-foreground">All caught up!</p>
                <p className="max-w-sm text-xs text-muted-foreground">
                  No mastery items are due right now. Add a new item or review any card from the All Items tab.
                </p>
                <button
                  type="button"
                  onClick={() => setTab("add")}
                  className="mt-2 inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
                >
                  <Plus size={12} aria-hidden="true" />
                  Add Mastery Item
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                        rungInfo(activeDrillItem.rung).badgeClass
                      }`}
                    >
                      Rung {rungInfo(activeDrillItem.rung).label}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      Reps: {activeDrillItem.reps} · Lapses: {activeDrillItem.lapses}
                    </span>
                  </div>
                  {activeDrillItem.sourceRef ? (
                    <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                      {activeDrillItem.sourceRef}
                    </span>
                  ) : null}
                </div>

                <div className="space-y-2 rounded-lg border border-border bg-background/70 p-4">
                  <h3 className="text-sm font-semibold text-foreground">{activeDrillItem.title}</h3>
                  <p className="text-[11px] italic text-muted-foreground">
                    {rungInfo(activeDrillItem.rung).cue}
                  </p>
                  <p className="whitespace-pre-wrap pt-1 text-xs leading-relaxed text-foreground">
                    {activeDrillItem.prompt}
                  </p>
                </div>

                {/* Optional Rung 3-4 Hermes Transfer/Defend Prompt */}
                {activeDrillItem.rung >= 3 ? (
                  <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-foreground">
                        Rung {activeDrillItem.rung} {activeDrillItem.rung >= 4 ? "Defense" : "Transfer"} Challenge
                      </span>
                      <div className="flex items-center gap-1.5">
                        {agents.length > 0 ? (
                          <select
                            aria-label="Challenge agent"
                            value={activeAgent?.id ?? ""}
                            disabled={challengeStreaming}
                            onChange={(e) => {
                              const next = Number(e.currentTarget.value);
                              if (Number.isInteger(next) && next > 0) {
                                setSelectedAgentId(next);
                              }
                            }}
                            className="max-w-36 rounded border border-border bg-background px-1.5 py-1 text-[11px] text-foreground disabled:opacity-40"
                          >
                            {agents.map((agent) => (
                              <option key={agent.id} value={agent.id}>
                                {agent.name}
                              </option>
                            ))}
                          </select>
                        ) : null}
                        <button
                          type="button"
                          disabled={challengeStreaming}
                          onClick={() => void runRungChallenge(activeDrillItem)}
                          className="inline-flex items-center gap-1 rounded border border-primary/40 bg-background px-2 py-1 text-[11px] font-medium text-primary hover:bg-primary/10 disabled:opacity-40"
                        >
                          {challengeStreaming ? (
                            <Loader2 size={11} className="animate-spin" aria-hidden="true" />
                          ) : (
                            <Sparkles size={11} aria-hidden="true" />
                          )}
                          Generate Challenge
                        </button>
                      </div>
                    </div>
                    {challengeText ? <Markdown source={challengeText} /> : null}
                    {challengeFallback ? (
                      <p className="text-[11px] text-muted-foreground">{challengeFallback}</p>
                    ) : null}
                  </div>
                ) : null}

                {/* Reveal Answer */}
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setRevealed((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent"
                  >
                    {revealed ? (
                      <>
                        <EyeOff size={13} aria-hidden="true" />
                        Hide Reference Answer
                      </>
                    ) : (
                      <>
                        <Eye size={13} aria-hidden="true" />
                        Reveal Reference Answer
                      </>
                    )}
                  </button>
                  {revealed ? (
                    <div className="rounded-lg border border-border bg-accent/25 p-3">
                      {activeDrillItem.referenceAnswer.trim() ? (
                        <Markdown source={activeDrillItem.referenceAnswer} />
                      ) : (
                        <p className="text-muted-foreground">No reference answer stored.</p>
                      )}
                    </div>
                  ) : null}
                </div>

                {/* Advance Rung + FSRS Rating Controls */}
                <div className="space-y-2.5 border-t border-border pt-3">
                  {activeDrillItem.rung < 4 ? (
                    <label className="flex cursor-pointer items-center gap-2 text-[11px] text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={advanceRung}
                        onChange={(e) => setAdvanceRung(e.currentTarget.checked)}
                        className="h-3.5 w-3.5 accent-primary"
                      />
                      <span>
                        Advance to Rung {activeDrillItem.rung + 1} ({rungInfo(activeDrillItem.rung + 1).label}) on Good / Easy
                      </span>
                    </label>
                  ) : null}

                  <div className="grid grid-cols-4 gap-2">
                    {(
                      [
                        { rating: 1, label: "1: Again", cls: "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20" },
                        { rating: 2, label: "2: Hard", cls: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20" },
                        { rating: 3, label: "3: Good", cls: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:bg-sky-500/20" },
                        { rating: 4, label: "4: Easy", cls: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20" },
                      ] as const satisfies readonly { rating: MasteryRating; label: string; cls: string }[]
                    ).map((btn) => (
                      <button
                        key={btn.rating}
                        type="button"
                        disabled={submittingRating}
                        onClick={() => void handleRate(btn.rating)}
                        className={`rounded-md border px-2 py-2 text-xs font-semibold transition-colors disabled:opacity-40 ${btn.cls}`}
                      >
                        {btn.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )
          ) : tab === "all" ? (
            allItems.length === 0 ? (
              <p className="py-8 text-center text-muted-foreground">
                No mastery items yet. Click Add Item or promote from Lyceum / Adler Coach.
              </p>
            ) : (
              <div className="space-y-2">
                {allItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-3 rounded-lg border border-border bg-background/60 p-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full border px-1.5 py-0.2 text-[10px] font-semibold ${
                            rungInfo(item.rung).badgeClass
                          }`}
                        >
                          Rung {rungInfo(item.rung).label}
                        </span>
                        <span className="truncate font-semibold text-foreground">{item.title}</span>
                      </div>
                      <p className="line-clamp-2 text-[11px] text-muted-foreground">{item.prompt}</p>
                      <div className="text-[10px] text-muted-foreground">
                        Reps: {item.reps} · Lapses: {item.lapses} · Due:{" "}
                        {new Date(item.dueAt).toLocaleDateString()}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          cancelActiveChallengeTurn();
                          setActiveDrillItem(item);
                          setRevealed(false);
                          setChallengeText("");
                          setChallengeFallback(null);
                          setTab("drill");
                        }}
                        className="rounded border border-border bg-card px-2 py-1 text-[11px] font-medium hover:bg-accent"
                      >
                        Drill
                      </button>
                      {confirmDeleteId === item.id ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleDeleteItem(item.id)}
                            className="rounded border border-destructive/50 bg-destructive px-2 py-1 text-[11px] font-medium text-destructive-foreground hover:opacity-90"
                          >
                            Confirm?
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded border border-border bg-card px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Delete ${item.title}`}
                          onClick={() => setConfirmDeleteId(item.id)}
                          className="rounded p-1 text-destructive hover:bg-destructive/10"
                        >
                          <Trash2 size={13} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : (
            <form onSubmit={(e) => void handleAddItem(e)} className="space-y-3">
              <label className="block space-y-1">
                <span className="font-medium text-foreground">Concept / Title</span>
                <input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g., Inversion vs. Direct Optimization"
                  required
                  className="w-full rounded border border-border bg-background px-2.5 py-1.5 text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-foreground">Drill Prompt</span>
                <textarea
                  rows={3}
                  value={newPrompt}
                  onChange={(e) => setNewPrompt(e.target.value)}
                  placeholder="Question or prompt to test recall, contrast, transfer, or defense..."
                  required
                  className="w-full rounded border border-border bg-background px-2.5 py-1.5 text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-foreground">Reference Answer (optional)</span>
                <textarea
                  rows={3}
                  value={newAnswer}
                  onChange={(e) => setNewAnswer(e.target.value)}
                  placeholder="Key points or criteria to check against after answering..."
                  className="w-full rounded border border-border bg-background px-2.5 py-1.5 text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-foreground">Starting Rung</span>
                <select
                  value={newRung}
                  onChange={(e) => setNewRung(Number(e.target.value) || 1)}
                  className="rounded border border-border bg-background px-2 py-1 text-xs"
                >
                  <option value={1}>Rung 1: Recall</option>
                  <option value={2}>Rung 2: Contrast</option>
                  <option value={3}>Rung 3: Transfer</option>
                  <option value={4}>Rung 4: Defend</option>
                </select>
              </label>
              <button
                type="submit"
                disabled={savingNew || !newTitle.trim() || !newPrompt.trim()}
                className="inline-flex items-center gap-1.5 rounded bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
              >
                <Plus size={13} aria-hidden="true" />
                {savingNew ? "Saving…" : "Add to Mastery Ladder"}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
}
