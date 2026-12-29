import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bookmark,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Copy,
  FileText,
  GraduationCap,
  ListChecks,
  Loader2,
  Lock,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { createBoardCardWithDescription } from "@/boards/BoardTargetPicker";
import { useDeskToast } from "@/components/ui/toast";
import { useRoomUiActions, useRoomUiSelector } from "@/desk/roomUiState";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { Markdown } from "@/markdown";
import { isoDate } from "../calendar/calendarModel";
import {
  useDesk,
  errorMessage,
  type AdlerLevel,
  type AgentSummary,
  type BoardRecord,
  type BookAdlerState,
  type BookGenre,
  type CriticismCriterion,
  type DraftSummary,
  type MarkInk,
  type MarkRole,
  type MountedVault,
  type PyramidTier,
  type ReaderBook,
  type ReaderHighlight,
  type ReaderNote,
  type VaultFileEntry,
} from "../desk";
import {
  actionsForAdlerLevel,
  buildAdlerCoachPrompt,
  canSelectDisagreeVerdict,
  formatQuoteToLyceumBlock,
  type AdlerCoachActionId,
} from "./adlerCoach";
import { FactionCorners, hasFactionSkin } from "../faction/FactionSeam";
import { useLook } from "../look";
import {
  ADLER_LEVEL_OPTIONS,
  BOOK_GENRE_OPTIONS,
  canUnlockTruthVerdict,
  CRITICISM_CRITERIA,
  defaultLocationForMode,
  defaultMarkMeta,
  formatCitation,
  genreLabels,
  highlightMetaKey,
  MARK_INK_OPTIONS,
  MARK_ROLE_OPTIONS,
  PYRAMID_TIER_OPTIONS,
  RESEARCH_PROMPT_CHIPS,
  STUDY_COACH_PROMPT_CHIPS,
} from "./libraryModel";
import {
  libraryAgentRoleLabel,
  resolveLibraryAgents,
  type LibraryAgentRole,
} from "./libraryAgents";

type RailTab = "xray" | "marks" | "terms" | "pins";

const XRAY_DURATION_SECONDS = 15 * 60;
const MAX_SITTINGS = 200;

type AdlerStudyRailProps = {
  book: ReaderBook;
  adler: BookAdlerState;
  notes: ReadonlyArray<ReaderNote>;
  highlights: ReadonlyArray<ReaderHighlight>;
  boards: ReadonlyArray<BoardRecord>;
  isCalibreMode: boolean;
  prefillQuote: { text: string; location: string; nonce: number } | null;
  prefillTerm: { text: string; location: string; nonce: number } | null;
  onUpdateAdler: (updater: (cur: BookAdlerState) => BookAdlerState) => void;
  onAddHighlight: (
    text: string,
    location: string,
    meta: { ink: MarkInk; role: MarkRole; synthesis: string; topics: string[] },
  ) => Promise<void>;
  onDeleteHighlight: (id: number) => Promise<void>;
  onAddNote: (content: string, location: string) => Promise<void>;
  onDeleteNote: (id: number) => Promise<void>;
  onJumpLocation: (location: string) => void;
  onAskAgent: (role: LibraryAgentRole, prompt: string) => void;
  onCloseCompact?: () => void;
};

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function AdlerStudyRail({
  book,
  adler,
  notes,
  highlights,
  boards,
  isCalibreMode,
  prefillQuote,
  prefillTerm,
  onUpdateAdler,
  onAddHighlight,
  onDeleteHighlight,
  onAddNote,
  onDeleteNote,
  onJumpLocation,
  onAskAgent,
  onCloseCompact,
}: AdlerStudyRailProps) {
  const desk = useDesk();
  const { paint } = useLook();
  const custodes = hasFactionSkin(paint);
  const { pushToast } = useDeskToast();
  const libraryStudyCoachAgentId = useRoomUiSelector((s) => s.libraryStudyCoachAgentId);
  const libraryResearchAgentId = useRoomUiSelector((s) => s.libraryResearchAgentId);
  const {
    setLibraryStudyCoachAgentId,
    setLibraryResearchAgentId,
  } = useRoomUiActions();
  const labels = genreLabels(adler.genre);

  const [tab, setTab] = useState<RailTab>("marks");
  const [dismissedWarmUpBookId, setDismissedWarmUpBookId] = useState<number | null>(null);

  // 15-min Inspectional X-Ray timer (bound to book.id with one-shot log guard)
  const [timerSeconds, setTimerSeconds] = useState(XRAY_DURATION_SECONDS);
  const [timerRunning, setTimerRunning] = useState(false);
  const loggedRunRef = useRef(false);

  // Mark capture state
  const [quoteText, setQuoteText] = useState("");
  const [quoteLoc, setQuoteLoc] = useState("");
  const [quoteSynthesis, setQuoteSynthesis] = useState("");
  const [quoteTopics, setQuoteTopics] = useState("");
  const [quoteInk, setQuoteInk] = useState<MarkInk>("gold");
  const [quoteRole, setQuoteRole] = useState<MarkRole>("quote");
  const [noteText, setNoteText] = useState("");

  // Terms & Arguments state
  const [termWord, setTermWord] = useState("");
  const [termMeaning, setTermMeaning] = useState("");
  const [termLoc, setTermLoc] = useState("");
  const [argPremise, setArgPremise] = useState("");
  const [argConclusion, setArgConclusion] = useState("");
  const [argLoc, setArgLoc] = useState("");

  // Return Pins & Recall Sitting state
  const [pinLabel, setPinLabel] = useState("");
  const [pinLoc, setPinLoc] = useState("");
  const [recallText, setRecallText] = useState("");
  const [sittingMinutes, setSittingMinutes] = useState("25");

  // Level-aware Adler Coach (ephemeral streamCouncilTurn)
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  const [coachResult, setCoachResult] = useState<{
    actionLabel: string;
    content: string;
    streaming: boolean;
    error: string | null;
    collapsed: boolean;
    turnId: string;
  } | null>(null);

  // Quote-to-Lyceum picker state
  const [lyceumPickerHighlight, setLyceumPickerHighlight] = useState<ReaderHighlight | null>(null);
  const [lyceumTargetsLoading, setLyceumTargetsLoading] = useState(false);
  const [lyceumVault, setLyceumVault] = useState<MountedVault | null>(null);
  const [lyceumVaultFiles, setLyceumVaultFiles] = useState<VaultFileEntry[]>([]);
  const [lyceumDrafts, setLyceumDrafts] = useState<DraftSummary[]>([]);
  const [lyceumDest, setLyceumDest] = useState<string>("new-draft");
  const [lyceumSending, setLyceumSending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void desk
      .listAgents()
      .then((list) => {
        if (!cancelled) setAgents(list);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [desk]);

  const levelCoachActions = actionsForAdlerLevel(adler.adlerLevel);

  const resolvedAgents = resolveLibraryAgents(agents, {
    libraryStudyCoachAgentId,
    libraryResearchAgentId,
  });
  const studyCoachLabel = libraryAgentRoleLabel("study_coach", resolvedAgents);
  const researchLabel = libraryAgentRoleLabel("research", resolvedAgents);

  async function runAdlerCoach(actionId: AdlerCoachActionId) {
    const agent = resolvedAgents.studyCoach;
    if (!agent) {
      pushToast("No Hermes agent configured for Study Coach.", "error");
      return;
    }
    const action = levelCoachActions.find((a) => a.id === actionId) ?? levelCoachActions[0];
    const built = buildAdlerCoachPrompt({
      actionId,
      book,
      adler,
      highlights,
      notes,
    });
    const turnId = `adler-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const sessionId = `library-adler-${book.id}-${Date.now()}`;
    setCoachResult({
      actionLabel: action?.label ?? "Adler Coach",
      content: "",
      streaming: true,
      error: null,
      collapsed: false,
      turnId,
    });
    try {
      await desk.streamCouncilTurn(
        turnId,
        sessionId,
        agent.id,
        built.roleLens,
        built.prompt,
        (ev) => {
          if (ev.turn_id !== turnId) return;
          if (ev.kind === "delta" && ev.text) {
            setCoachResult((prev) =>
              prev && prev.turnId === turnId
                ? { ...prev, content: `${prev.content}${ev.text}` }
                : prev,
            );
          } else if (ev.kind === "error") {
            setCoachResult((prev) =>
              prev && prev.turnId === turnId
                ? { ...prev, streaming: false, error: sanitizeDiagnosticsText(ev.text || "Stream error") }
                : prev,
            );
          } else if (ev.kind === "done") {
            setCoachResult((prev) =>
              prev && prev.turnId === turnId ? { ...prev, streaming: false } : prev,
            );
          }
        },
      );
      setCoachResult((prev) =>
        prev && prev.turnId === turnId ? { ...prev, streaming: false } : prev,
      );
    } catch (err: unknown) {
      setCoachResult((prev) =>
        prev && prev.turnId === turnId
          ? { ...prev, streaming: false, error: sanitizeDiagnosticsText(errorMessage(err)) }
          : prev,
      );
    }
  }

  async function openQuoteToLyceum(h: ReaderHighlight) {
    setLyceumPickerHighlight(h);
    setLyceumTargetsLoading(true);
    try {
      const [vaults, draftList] = await Promise.all([
        desk.vaultListMounted().catch((): MountedVault[] => []),
        desk.listDraftSummaries(undefined, 200).catch((): DraftSummary[] => []),
      ]);
      const writableVault = vaults.find((v) => !v.read_only) ?? null;
      setLyceumVault(writableVault);
      setLyceumDrafts(draftList.slice(0, 30));
      if (writableVault) {
        const files = await desk
          .vaultListFiles(writableVault.id)
          .catch((): VaultFileEntry[] => []);
        setLyceumVaultFiles(files.slice(0, 40));
        if (files[0]) {
          setLyceumDest(`vault:${files[0].rel_path}`);
        } else {
          setLyceumDest("new-draft");
        }
      } else {
        setLyceumVaultFiles([]);
        setLyceumDest(draftList[0] ? `draft:${draftList[0].id}` : "new-draft");
      }
    } finally {
      setLyceumTargetsLoading(false);
    }
  }

  async function confirmSendQuoteToLyceum() {
    if (!lyceumPickerHighlight) return;
    const h = lyceumPickerHighlight;
    const meta = adler.markMetas[highlightMetaKey(h.id)] ?? defaultMarkMeta();
    const block = formatQuoteToLyceumBlock({
      bookId: book.id,
      bookTitle: book.title,
      bookAuthor: book.author,
      quote: h.text,
      location: h.location,
      synthesis: meta.synthesis,
    });
    setLyceumSending(true);
    try {
      if (lyceumDest.startsWith("vault:") && lyceumVault) {
        const relPath = lyceumDest.slice("vault:".length);
        const existing = await desk.vaultReadNote(lyceumVault.id, relPath);
        await desk.vaultWriteNote(
          lyceumVault.id,
          relPath,
          `${existing.body.trimEnd()}\n${block}`,
          existing.mtime_ms,
        );
        pushToast(`Appended quote to ${existing.title} in ${lyceumVault.name}.`, "success");
      } else if (lyceumDest.startsWith("draft:")) {
        const draftId = Number(lyceumDest.slice("draft:".length));
        const existing = await desk.getDraft(draftId);
        await desk.saveDraftMeta(
          existing.id,
          existing.title,
          `${existing.body.trimEnd()}\n${block}`,
          existing.folder,
          existing.tags,
        );
        pushToast(`Appended quote to draft "${existing.title}".`, "success");
      } else {
        const created = await desk.saveDraftMeta(
          null,
          `Reading Notes — ${book.title}`,
          `# Reading Notes — ${book.title}\n${block}`,
          "Reading",
          ["quote", "reading"],
        );
        pushToast(`Created Lyceum draft "${created.title}".`, "success");
      }
      setLyceumPickerHighlight(null);
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    } finally {
      setLyceumSending(false);
    }
  }

  const finishAndLogXray = useCallback(
    (elapsedSeconds: number) => {
      if (loggedRunRef.current) return;
      loggedRunRef.current = true;
      setTimerRunning(false);
      setTimerSeconds(XRAY_DURATION_SECONDS);
      if (adler.sittings.length >= MAX_SITTINGS) {
        pushToast("Sitting log is full (200 entries max).", "error");
        return;
      }
      const minutes = Math.max(1, Math.round(elapsedSeconds / 60));
      onUpdateAdler((cur) => ({
        ...cur,
        sittings: [
          {
            id: crypto.randomUUID(),
            date: isoDate(new Date()),
            minutes,
            recall: "X-Ray inspectional sitting",
            adlerLevel: "inspectional",
          },
          ...cur.sittings,
        ],
      }));
      pushToast(`Logged ${minutes}m X-Ray inspectional sitting.`, "success");
    },
    [adler.sittings.length, onUpdateAdler, pushToast],
  );

  // Reset X-Ray timer when switching books
  useEffect(() => {
    setTimerRunning(false);
    setTimerSeconds(XRAY_DURATION_SECONDS);
    loggedRunRef.current = false;
  }, [book.id]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setTimerSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  useEffect(() => {
    if (timerRunning && timerSeconds === 0) {
      finishAndLogXray(XRAY_DURATION_SECONDS);
    }
  }, [timerRunning, timerSeconds, finishAndLogXray]);

  useEffect(() => {
    if (!prefillQuote) return;
    setTab("marks");
    setQuoteText(prefillQuote.text);
    setQuoteLoc(prefillQuote.location);
  }, [prefillQuote]);

  useEffect(() => {
    if (!prefillTerm) return;
    setTab("terms");
    setTermWord(prefillTerm.text);
    setTermLoc(prefillTerm.location);
  }, [prefillTerm]);

  const latestRecall = adler.sittings.find((s) => s.recall.trim().length > 0)?.recall ?? "";
  const latestOpenPin = adler.returnPins.find((p) => !p.resolved) ?? null;
  const showWarmUp =
    dismissedWarmUpBookId !== book.id && (latestRecall.length > 0 || latestOpenPin !== null);
  const verdictUnlocked = canUnlockTruthVerdict(adler.fourQuestions);

  const bookContextSummary = [
    `Book: "${book.title}"${book.author ? ` by ${book.author}` : ""}`,
    `Adler Level: ${adler.adlerLevel} | Genre: ${adler.genre}`,
    adler.fourQuestions.q1Whole.trim() ? `My Q1 (Whole): ${adler.fourQuestions.q1Whole.trim()}` : "",
    adler.fourQuestions.q2Detail.trim() ? `My Q2 (Detail): ${adler.fourQuestions.q2Detail.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  async function handlePasteClipboardQuote() {
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        pushToast("Clipboard is empty.", "info");
        return;
      }
      setQuoteText(clip.trim());
      if (!quoteLoc.trim() && isCalibreMode) {
        setQuoteLoc("Calibre-Web");
      }
      pushToast("Pasted quote — add your own words below!", "success");
    } catch {
      pushToast("Clipboard access blocked — paste directly with Ctrl+V.", "info");
    }
  }

  async function pushToFocus(text: string) {
    const clean = text.trim();
    if (!clean) return;
    try {
      await desk.addFocusLine(`[${book.title}] ${clean}`);
      pushToast("Added action to Focus Today.", "success");
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    }
  }

  async function pushToBoard(title: string, description: string) {
    const targetBoard = boards[0]?.id ?? null;
    if (targetBoard === null) {
      pushToast("No board available.", "error");
      return;
    }
    try {
      const cols = await desk.listColumns(targetBoard);
      const firstCol = cols[0];
      if (!firstCol) {
        pushToast("Selected board has no columns.", "error");
        return;
      }
      await createBoardCardWithDescription(
        desk,
        targetBoard,
        firstCol.id,
        title.slice(0, 120),
        description,
      );
      pushToast("Pushed card to Boards.", "success");
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    }
  }

  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-card text-xs">
      <FactionCorners paint={paint} />

      {/* Top Adler Controls & 15m X-Ray Timer */}
      <div className="space-y-2 border-b border-border p-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                custodes
                  ? "bg-[var(--desk-cloth)] text-[var(--desk-cloth-ink)]"
                  : "bg-primary/15 text-primary"
              }`}
            >
              Adler Rail
            </span>
            <span className="font-mono text-[11px] text-muted-foreground">
              {Math.round(adler.progressPercent)}%
            </span>
          </div>
          <div className="flex items-center gap-1">
            <span className="font-mono text-[11px] text-foreground">{formatTimer(timerSeconds)}</span>
            <button
              type="button"
              aria-label={timerRunning ? "Pause X-Ray timer" : "Start 15-min X-Ray timer"}
              onClick={() => {
                if (!timerRunning) {
                  loggedRunRef.current = false;
                }
                setTimerRunning((v) => !v);
              }}
              className="rounded border border-border bg-background p-1 hover:bg-accent"
            >
              {timerRunning ? <Pause size={11} aria-hidden="true" /> : <Play size={11} aria-hidden="true" />}
            </button>
            <button
              type="button"
              title="Finish X-Ray timer and log to Sitting Log (available after 1 min)"
              disabled={XRAY_DURATION_SECONDS - timerSeconds < 60}
              onClick={() => finishAndLogXray(XRAY_DURATION_SECONDS - timerSeconds)}
              className="rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium hover:bg-accent disabled:opacity-40"
            >
              Finish &amp; Log
            </button>
            <button
              type="button"
              aria-label="Reset X-Ray timer"
              onClick={() => {
                setTimerRunning(false);
                setTimerSeconds(XRAY_DURATION_SECONDS);
                loggedRunRef.current = false;
              }}
              className="rounded border border-border bg-background p-1 hover:bg-accent"
            >
              <RotateCcw size={11} aria-hidden="true" />
            </button>
            {onCloseCompact ? (
              <button
                type="button"
                aria-label="Close Adler Study Rail"
                onClick={onCloseCompact}
                className="rounded p-1 hover:bg-accent"
              >
                <X size={13} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <select
            aria-label="Adler reading level"
            value={adler.adlerLevel}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "elementary" || v === "inspectional" || v === "analytical" || v === "syntopical") {
                const nextLevel: AdlerLevel = v;
                onUpdateAdler((cur) => ({ ...cur, adlerLevel: nextLevel }));
              }
            }}
            className="rounded border border-border bg-background px-2 py-1 text-[11px]"
          >
            {ADLER_LEVEL_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                Level: {opt.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Book genre"
            value={adler.genre}
            onChange={(e) => {
              const v = e.target.value;
              if (
                v === "general" ||
                v === "philosophy" ||
                v === "practical" ||
                v === "history" ||
                v === "science" ||
                v === "literature"
              ) {
                const nextGenre: BookGenre = v;
                onUpdateAdler((cur) => ({ ...cur, genre: nextGenre }));
              }
            }}
            className="rounded border border-border bg-background px-2 py-1 text-[11px]"
          >
            {BOOK_GENRE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Level-Aware Grounded Adler Coach (Ephemeral Council Turn) */}
        <div className="space-y-1.5 pt-0.5">
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[10px] font-semibold text-primary">Adler Coach:</span>
            {levelCoachActions.map((act) => (
              <button
                key={act.id}
                type="button"
                title={act.description}
                disabled={agents.length === 0 || coachResult?.streaming === true}
                onClick={() => void runAdlerCoach(act.id)}
                className="inline-flex items-center gap-1 rounded border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/20 disabled:opacity-40"
              >
                <Sparkles size={9} aria-hidden="true" />
                {act.label}
              </button>
            ))}
          </div>
          {coachResult ? (
            <div className="rounded border border-border bg-background/80 text-[11px]">
              <div className="flex items-center justify-between gap-1 border-b border-border/60 px-2 py-1">
                <button
                  type="button"
                  onClick={() =>
                    setCoachResult((prev) => (prev ? { ...prev, collapsed: !prev.collapsed } : null))
                  }
                  className="flex min-w-0 flex-1 items-center gap-1 text-left font-medium text-foreground"
                >
                  {coachResult.collapsed ? (
                    <ChevronRight size={11} aria-hidden="true" />
                  ) : (
                    <ChevronDown size={11} aria-hidden="true" />
                  )}
                  <span className="truncate">{coachResult.actionLabel}</span>
                </button>
                <div className="flex items-center gap-1">
                  {coachResult.streaming ? (
                    <button
                      type="button"
                      onClick={() => {
                        void desk.cancelAgentTurn(coachResult.turnId).catch(() => undefined);
                        setCoachResult((prev) => (prev ? { ...prev, streaming: false } : null));
                      }}
                      className="inline-flex items-center gap-0.5 rounded border border-destructive/40 px-1 py-0.5 text-[10px] text-destructive"
                    >
                      <Square size={8} aria-hidden="true" />
                      Stop
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label="Close Adler Coach preview"
                      onClick={() => setCoachResult(null)}
                      className="rounded p-0.5 text-muted-foreground hover:bg-accent"
                    >
                      <X size={11} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
              {!coachResult.collapsed ? (
                <div className="max-h-48 space-y-1.5 overflow-y-auto p-2">
                  {coachResult.streaming && !coachResult.content ? (
                    <div className="flex items-center gap-1.5 text-muted-foreground">
                      <Loader2 size={11} className="animate-spin" aria-hidden="true" />
                      <span>Coaching…</span>
                    </div>
                  ) : null}
                  {coachResult.error ? (
                    <p className="text-destructive">{coachResult.error}</p>
                  ) : null}
                  {coachResult.content ? <Markdown source={coachResult.content} /> : null}
                  {!coachResult.streaming && coachResult.content ? (
                    <div className="flex flex-wrap gap-1 border-t border-border/60 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          void onAddNote(
                            `[${coachResult.actionLabel}]\n${coachResult.content.trim()}`,
                            defaultLocationForMode(isCalibreMode, adler.lastLocation),
                          );
                        }}
                        className="inline-flex items-center gap-1 rounded border border-border bg-card px-1.5 py-0.5 text-[10px] hover:bg-accent"
                      >
                        <Plus size={10} aria-hidden="true" />
                        Promote to Margin Note
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void desk
                            .upsertMasteryItem({
                              title: `${book.title}: ${coachResult.actionLabel}`.slice(0, 200),
                              prompt: `From "${book.title}" (${adler.adlerLevel}): answer the key Adlerian check from ${coachResult.actionLabel}.`,
                              referenceAnswer: coachResult.content.slice(0, 7500),
                              sourceRef: `book:${book.id}`,
                              rung: 1,
                            })
                            .then(() => pushToast("Added to Mastery Ladder.", "success"))
                            .catch((err: unknown) =>
                              pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error"),
                            );
                        }}
                        className="inline-flex items-center gap-1 rounded border border-border bg-card px-1.5 py-0.5 text-[10px] hover:bg-accent"
                      >
                        <GraduationCap size={10} aria-hidden="true" />
                        Mastery
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Configurable Library Agent Roles (Study Coach + Research Assistant) */}
        <div className="grid grid-cols-2 gap-1.5 pt-0.5">
          <label className="space-y-0.5">
            <span className="block text-[10px] font-medium text-muted-foreground">
              Study Coach
            </span>
            <select
              aria-label="Study Coach agent"
              disabled={agents.length === 0}
              value={resolvedAgents.studyCoach?.id ?? ""}
              onChange={(e) => {
                const parsed = Number(e.currentTarget.value);
                setLibraryStudyCoachAgentId(
                  Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null,
                );
              }}
              className="w-full rounded border border-border bg-background px-1.5 py-0.5 text-[10px] text-foreground disabled:opacity-50"
            >
              {agents.length === 0 ? (
                <option value="">No agents</option>
              ) : (
                agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))
              )}
            </select>
          </label>
          <label className="space-y-0.5">
            <span className="block text-[10px] font-medium text-muted-foreground">
              Research Assistant
            </span>
            <select
              aria-label="Research Assistant agent"
              disabled={agents.length === 0}
              value={resolvedAgents.research?.id ?? ""}
              onChange={(e) => {
                const parsed = Number(e.currentTarget.value);
                setLibraryResearchAgentId(
                  Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null,
                );
              }}
              className="w-full rounded border border-border bg-background px-1.5 py-0.5 text-[10px] text-foreground disabled:opacity-50"
            >
              {agents.length === 0 ? (
                <option value="">No agents</option>
              ) : (
                agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))
              )}
            </select>
          </label>
        </div>

        {/* Dual-Track Study Coach (Socratic) & Research Assistant (Wiki) Prompt Chips */}
        <div className="space-y-1 pt-0.5">
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[10px] font-semibold text-primary">{studyCoachLabel}:</span>
            {STUDY_COACH_PROMPT_CHIPS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() =>
                  onAskAgent("study_coach", chip.build(bookContextSummary, studyCoachLabel))
                }
                className="rounded border border-border bg-background px-1.5 py-0.5 text-[10px] hover:bg-accent"
              >
                {chip.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[10px] font-semibold text-muted-foreground">
              {researchLabel}:
            </span>
            {RESEARCH_PROMPT_CHIPS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() =>
                  onAskAgent("research", chip.build(bookContextSummary, researchLabel))
                }
                className="rounded border border-border bg-background px-1.5 py-0.5 text-[10px] hover:bg-accent"
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Warm-Up Banner on Re-Open */}
      {showWarmUp ? (
        <div className="flex items-start justify-between gap-2 border-b border-border bg-accent/30 px-2.5 py-2 text-[11px]">
          <div className="min-w-0 space-y-0.5">
            <p className="font-medium text-foreground">Reading Warm-Up</p>
            {latestRecall ? (
              <p className="truncate text-muted-foreground">Last recall: {latestRecall}</p>
            ) : null}
            {latestOpenPin ? (
              <button
                type="button"
                onClick={() => onJumpLocation(latestOpenPin.location)}
                className="truncate text-primary underline-offset-2 hover:underline"
              >
                Open pin: {latestOpenPin.label}
              </button>
            ) : null}
          </div>
          <button
            type="button"
            aria-label="Dismiss warm-up banner"
            onClick={() => setDismissedWarmUpBookId(book.id)}
            className="rounded p-0.5 hover:bg-accent"
          >
            <X size={12} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Rail Tabs */}
      <div className="grid grid-cols-4 gap-1 border-b border-border p-1.5 text-[11px]" role="tablist">
        {(
          [
            { id: "marks", label: `Marks (${highlights.length + notes.length})` },
            { id: "xray", label: "X-Ray & 4Q" },
            { id: "terms", label: `Terms (${adler.terms.length})` },
            { id: "pins", label: `Pins (${adler.returnPins.filter((p) => !p.resolved).length})` },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`truncate rounded px-1.5 py-1 font-medium ${
              tab === item.id
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-foreground"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Tab Bodies */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {tab === "marks" ? (
          <>
            {/* Empty-Box Quote Capture */}
            <form
              className="space-y-2 rounded-md border border-border bg-background/60 p-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (!quoteText.trim()) return;
                const loc = defaultLocationForMode(isCalibreMode, quoteLoc || adler.lastLocation);
                const topics = quoteTopics
                  .split(/[,\s]+/)
                  .map((t) => t.replace(/^#/, "").trim().toLowerCase())
                  .filter(Boolean);
                void onAddHighlight(quoteText.trim(), loc, {
                  ink: quoteInk,
                  role: quoteRole,
                  synthesis: quoteSynthesis.trim(),
                  topics,
                }).then(() => {
                  setQuoteText("");
                  setQuoteSynthesis("");
                  setQuoteTopics("");
                });
              }}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-medium text-foreground">Capture Passage</span>
                <button
                  type="button"
                  onClick={() => void handlePasteClipboardQuote()}
                  className="inline-flex items-center gap-1 rounded border border-border bg-card px-1.5 py-0.5 text-[10px] hover:bg-accent"
                >
                  <ClipboardPaste size={10} aria-hidden="true" />
                  Paste Clipboard
                </button>
              </div>
              <textarea
                rows={2}
                value={quoteText}
                onChange={(e) => setQuoteText(e.target.value)}
                placeholder="Verbatim quote or passage..."
                className="w-full rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary"
              />
              <textarea
                rows={2}
                value={quoteSynthesis}
                onChange={(e) => setQuoteSynthesis(e.target.value)}
                placeholder="Empty Box — In your own words, why does this matter?"
                className="w-full rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                {MARK_INK_OPTIONS.map((ink) => (
                  <button
                    key={ink.id}
                    type="button"
                    title={`${ink.label}: ${ink.meaning}`}
                    aria-label={`${ink.label} ink (${ink.meaning})`}
                    onClick={() => setQuoteInk(ink.id)}
                    className={`h-4 w-4 rounded-full ${ink.swatchClass} ${
                      quoteInk === ink.id ? "ring-2 ring-foreground ring-offset-1 ring-offset-background" : "opacity-65 hover:opacity-100"
                    }`}
                  />
                ))}
                <select
                  aria-label="Mark role"
                  value={quoteRole}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (
                      v === "quote" ||
                      v === "term" ||
                      v === "proposition" ||
                      v === "argument" ||
                      v === "question" ||
                      v === "synthesis"
                    ) {
                      setQuoteRole(v);
                    }
                  }}
                  className="rounded border border-border bg-background px-1.5 py-0.5 text-[11px]"
                >
                  {MARK_ROLE_OPTIONS.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  value={quoteLoc}
                  onChange={(e) => setQuoteLoc(e.target.value)}
                  placeholder={isCalibreMode ? "Location (Calibre-Web)" : "Page / Ch."}
                  className="rounded border border-border bg-background px-2 py-1 text-[11px]"
                />
                <input
                  value={quoteTopics}
                  onChange={(e) => setQuoteTopics(e.target.value)}
                  placeholder="#topics (comma/space)"
                  className="rounded border border-border bg-background px-2 py-1 text-[11px]"
                />
              </div>
              <button
                type="submit"
                disabled={!quoteText.trim()}
                className="inline-flex w-full items-center justify-center gap-1 rounded bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
              >
                <Plus size={12} aria-hidden="true" />
                Save Mark
              </button>
            </form>

            {/* Saved Highlights */}
            <div className="space-y-2">
              {highlights.map((h) => {
                const meta = adler.markMetas[highlightMetaKey(h.id)] ?? defaultMarkMeta();
                const inkCfg = MARK_INK_OPTIONS.find((i) => i.id === meta.ink) ?? MARK_INK_OPTIONS[0];
                return (
                  <div
                    key={h.id}
                    className={`space-y-1.5 rounded border border-border border-l-4 bg-background/50 p-2 ${
                      inkCfg?.borderClass ?? "border-l-amber-400"
                    }`}
                  >
                    <p className="whitespace-pre-wrap text-foreground">“{h.text}”</p>
                    {meta.synthesis ? (
                      <p className="rounded bg-accent/30 px-2 py-1 text-[11px] text-muted-foreground">
                        <span className="font-medium text-foreground">My words:</span> {meta.synthesis}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-muted-foreground">
                      <button
                        type="button"
                        onClick={() => onJumpLocation(h.location)}
                        className="truncate font-mono hover:text-primary hover:underline"
                      >
                        {h.location} · {meta.role}
                      </button>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          title="Send Quote to Lyceum (with Empty Reflection Box)"
                          aria-label="Send quote to Lyceum"
                          onClick={() => void openQuoteToLyceum(h)}
                          className="rounded p-1 hover:bg-accent hover:text-foreground"
                        >
                          <FileText size={11} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          title="Copy formatted citation"
                          aria-label="Copy formatted citation"
                          onClick={() => {
                            void navigator.clipboard.writeText(formatCitation(h.text, book, h.location));
                            pushToast("Citation copied.", "success");
                          }}
                          className="rounded p-1 hover:bg-accent hover:text-foreground"
                        >
                          <Copy size={11} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          title={`Ask ${studyCoachLabel}`}
                          aria-label={`Ask ${studyCoachLabel} about quote`}
                          onClick={() =>
                            onAskAgent(
                              "study_coach",
                              `[Passage from "${book.title}" (${h.location})]\n> ${h.text}\n\nPress my understanding of this passage without summarizing ahead.`,
                            )
                          }
                          className="rounded p-1 hover:bg-accent hover:text-foreground"
                        >
                          <Sparkles size={11} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          title={`Ask ${researchLabel}`}
                          aria-label={`Ask ${researchLabel} about quote`}
                          onClick={() =>
                            onAskAgent(
                              "research",
                              `[Passage from "${book.title}" (${h.location})]\n> ${h.text}\n\nSearch my Obsidian wiki for related or contrasting notes.`,
                            )
                          }
                          className="rounded p-1 hover:bg-accent hover:text-foreground"
                        >
                          <BookOpen size={11} aria-hidden="true" />
                        </button>
                        {meta.ink === "emerald" ? (
                          <button
                            type="button"
                            title="Send to Focus Today"
                            aria-label="Send to Focus Today"
                            onClick={() => void pushToFocus(meta.synthesis || h.text)}
                            className="rounded p-1 hover:bg-accent hover:text-foreground"
                          >
                            <Send size={11} aria-hidden="true" />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          aria-label="Delete highlight"
                          onClick={() => void onDeleteHighlight(h.id)}
                          className="rounded p-1 text-destructive hover:bg-destructive/10"
                        >
                          <Trash2 size={11} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    {lyceumPickerHighlight?.id === h.id ? (
                      <div className="space-y-1.5 rounded border border-primary/40 bg-card p-2 text-[11px]">
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-foreground">Send Quote to Lyceum</span>
                          <button
                            type="button"
                            aria-label="Cancel Quote-to-Lyceum"
                            onClick={() => setLyceumPickerHighlight(null)}
                            className="rounded p-0.5 hover:bg-accent"
                          >
                            <X size={11} aria-hidden="true" />
                          </button>
                        </div>
                        {lyceumTargetsLoading ? (
                          <p className="text-muted-foreground">Loading vault notes &amp; drafts…</p>
                        ) : (
                          <>
                            <select
                              aria-label="Select Lyceum destination"
                              value={lyceumDest}
                              onChange={(e) => setLyceumDest(e.target.value)}
                              className="w-full rounded border border-border bg-background px-1.5 py-1 text-[11px]"
                            >
                              <option value="new-draft">+ New Lyceum Draft</option>
                              {lyceumVault && lyceumVaultFiles.length > 0 ? (
                                <optgroup label={`Vault: ${lyceumVault.name}`}>
                                  {lyceumVaultFiles.map((f) => (
                                    <option key={f.rel_path} value={`vault:${f.rel_path}`}>
                                      {f.title} ({f.rel_path})
                                    </option>
                                  ))}
                                </optgroup>
                              ) : null}
                              {lyceumDrafts.length > 0 ? (
                                <optgroup label="Local Drafts">
                                  {lyceumDrafts.map((d) => (
                                    <option key={d.id} value={`draft:${d.id}`}>
                                      {d.title || "Untitled Draft"}
                                    </option>
                                  ))}
                                </optgroup>
                              ) : null}
                            </select>
                            <button
                              type="button"
                              disabled={lyceumSending}
                              onClick={() => void confirmSendQuoteToLyceum()}
                              className="inline-flex w-full items-center justify-center gap-1 rounded bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
                            >
                              <FileText size={11} aria-hidden="true" />
                              {lyceumSending ? "Sending…" : "Append Citation + Empty Box"}
                            </button>
                          </>
                        )}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>

            {/* Quick Reading Note */}
            <form
              className="space-y-1.5 border-t border-border pt-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!noteText.trim()) return;
                const loc = defaultLocationForMode(isCalibreMode, adler.lastLocation);
                void onAddNote(noteText.trim(), loc).then(() => setNoteText(""));
              }}
            >
              <span className="font-medium text-foreground">Quick Margin Note</span>
              <div className="flex gap-1">
                <input
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder="Jot a thought (#topic)..."
                  className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 text-xs"
                />
                <button
                  type="submit"
                  disabled={!noteText.trim()}
                  className="rounded border border-border bg-background px-2 py-1 text-[11px] hover:bg-accent disabled:opacity-40"
                >
                  Add
                </button>
              </div>
              {notes.map((n) => (
                <div
                  key={n.id}
                  className="flex items-start justify-between gap-2 rounded border border-border bg-background/40 px-2 py-1.5"
                >
                  <div className="min-w-0">
                    <p className="whitespace-pre-wrap text-foreground">{n.content}</p>
                    <span className="font-mono text-[10px] text-muted-foreground">{n.location}</span>
                  </div>
                  <button
                    type="button"
                    aria-label="Delete note"
                    onClick={() => void onDeleteNote(n.id)}
                    className="rounded p-1 text-destructive hover:bg-destructive/10"
                  >
                    <Trash2 size={11} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </form>
          </>
        ) : null}

        {tab === "xray" ? (
          <div className="space-y-3">
            {/* Inspectional X-Ray */}
            <div className="space-y-2 rounded-md border border-border bg-background/60 p-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-foreground">Inspectional X-Ray</span>
                <select
                  aria-label="Pyramid tier"
                  value={adler.pyramidTier}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === "skim" || v === "one-read" || v === "inexhaustible") {
                      const nextTier: PyramidTier = v;
                      onUpdateAdler((cur) => ({ ...cur, pyramidTier: nextTier }));
                    }
                  }}
                  className="rounded border border-border bg-background px-1.5 py-0.5 text-[11px]"
                >
                  {PYRAMID_TIER_OPTIONS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <input
                value={adler.xray.classification}
                onChange={(e) =>
                  onUpdateAdler((cur) => ({
                    ...cur,
                    xray: { ...cur.xray, classification: e.target.value },
                  }))
                }
                placeholder="Kind of book (e.g. Practical philosophy, History)..."
                className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
              />
              <textarea
                rows={2}
                value={adler.xray.wholeSummary}
                onChange={(e) =>
                  onUpdateAdler((cur) => ({
                    ...cur,
                    xray: { ...cur.xray, wholeSummary: e.target.value },
                  }))
                }
                placeholder="The whole book in 1-2 sentences..."
                className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
              />
              <textarea
                rows={3}
                value={adler.xray.skeletonOutline}
                onChange={(e) =>
                  onUpdateAdler((cur) => ({
                    ...cur,
                    xray: { ...cur.xray, skeletonOutline: e.target.value },
                  }))
                }
                placeholder="Skeleton / key parts from skimming the TOC..."
                className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
              />
            </div>

            {/* Four Questions + Rule 9 Understanding Gate */}
            <div className="space-y-2.5 rounded-md border border-border bg-background/60 p-2.5">
              <span className="font-semibold text-foreground">Adler&apos;s Four Questions</span>
              <label className="block space-y-1">
                <span className="text-[11px] text-muted-foreground">Q1 — What is the book about as a whole?</span>
                <textarea
                  rows={2}
                  value={adler.fourQuestions.q1Whole}
                  onChange={(e) =>
                    onUpdateAdler((cur) => ({
                      ...cur,
                      fourQuestions: { ...cur.fourQuestions, q1Whole: e.target.value },
                    }))
                  }
                  className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-muted-foreground">Q2 — What is being said in detail, and how?</span>
                <textarea
                  rows={2}
                  value={adler.fourQuestions.q2Detail}
                  onChange={(e) =>
                    onUpdateAdler((cur) => ({
                      ...cur,
                      fourQuestions: { ...cur.fourQuestions, q2Detail: e.target.value },
                    }))
                  }
                  className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
                />
              </label>

              {/* Rule 9 Gate */}
              <div className="space-y-1.5 rounded border border-border bg-card p-2">
                <span className="flex items-center gap-1 text-[11px] font-medium text-foreground">
                  {!verdictUnlocked ? <Lock size={11} aria-hidden="true" /> : <Check size={11} aria-hidden="true" />}
                  Q3 — {labels.q3Prompt}
                </span>
                <label className="flex cursor-pointer items-center gap-2 text-[11px] text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={adler.fourQuestions.understoodClaimed}
                    onChange={(e) =>
                      onUpdateAdler((cur) => ({
                        ...cur,
                        fourQuestions: {
                          ...cur.fourQuestions,
                          understoodClaimed: e.currentTarget.checked,
                        },
                      }))
                    }
                    className="h-3.5 w-3.5 accent-primary"
                  />
                  <span>Rule 9: I can state the author&apos;s argument in my own words.</span>
                </label>
                {verdictUnlocked ? (
                  <div className="space-y-1 pt-1">
                    <span className="block text-[10px] text-muted-foreground">
                      Rules 11–15 Criteria (required before Disagree):
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {CRITICISM_CRITERIA.map((c) => {
                        const active = adler.fourQuestions.criteria.includes(c.id);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() =>
                              onUpdateAdler((cur) => {
                                const prev = cur.fourQuestions.criteria;
                                const next: CriticismCriterion[] = active
                                  ? prev.filter((item) => item !== c.id)
                                  : [...prev, c.id];
                                const nextVerdict =
                                  cur.fourQuestions.verdict === "disagree" && next.length === 0
                                    ? ""
                                    : cur.fourQuestions.verdict;
                                return {
                                  ...cur,
                                  fourQuestions: {
                                    ...cur.fourQuestions,
                                    criteria: next,
                                    verdict: nextVerdict,
                                  },
                                };
                              })
                            }
                            className={`rounded border px-1.5 py-0.5 text-[10px] ${
                              active
                                ? "border-primary bg-accent font-medium text-foreground"
                                : "border-border bg-background text-muted-foreground"
                            }`}
                          >
                            {c.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
                <div className="flex gap-1">
                  {(["agree", "disagree", "suspend"] as const).map((v) => {
                    const disagreeBlocked =
                      v === "disagree" && !canSelectDisagreeVerdict(adler.fourQuestions);
                    return (
                      <button
                        key={v}
                        type="button"
                        disabled={!verdictUnlocked || disagreeBlocked}
                        title={
                          disagreeBlocked && verdictUnlocked
                            ? "Select at least one Adler Rule 11–15 criterion above before disagreeing"
                            : undefined
                        }
                        onClick={() =>
                          onUpdateAdler((cur) => {
                            if (v === "disagree" && !canSelectDisagreeVerdict(cur.fourQuestions)) {
                              return cur;
                            }
                            return {
                              ...cur,
                              fourQuestions: { ...cur.fourQuestions, verdict: v },
                            };
                          })
                        }
                        className={`flex-1 rounded border px-2 py-1 text-[11px] capitalize disabled:opacity-40 ${
                          adler.fourQuestions.verdict === v
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background hover:bg-accent"
                        }`}
                      >
                        {v}
                      </button>
                    );
                  })}
                </div>
                {verdictUnlocked && adler.fourQuestions.criteria.length === 0 ? (
                  <p className="text-[10px] text-amber-600 dark:text-amber-400">
                    Rule 11–15 Guard: select at least one criterion above (Uninformed, Misinformed, Illogical, or Incomplete) to unlock Disagree.
                  </p>
                ) : null}
                <textarea
                  rows={2}
                  disabled={!verdictUnlocked}
                  value={adler.fourQuestions.q3Truth}
                  onChange={(e) =>
                    onUpdateAdler((cur) => ({
                      ...cur,
                      fourQuestions: { ...cur.fourQuestions, q3Truth: e.target.value },
                    }))
                  }
                  placeholder={verdictUnlocked ? "Reasons & evidence for your verdict..." : "Check Rule 9 above to unlock Q3..."}
                  className="w-full rounded border border-border bg-background px-2 py-1 text-xs disabled:opacity-50"
                />
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] text-muted-foreground">Q4 — {labels.q4Prompt}</span>
                <textarea
                  rows={2}
                  value={adler.fourQuestions.q4Significance}
                  onChange={(e) =>
                    onUpdateAdler((cur) => ({
                      ...cur,
                      fourQuestions: { ...cur.fourQuestions, q4Significance: e.target.value },
                    }))
                  }
                  className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
                />
              </label>

              {labels.isPractical && adler.fourQuestions.q4Significance.trim().length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void pushToFocus(adler.fourQuestions.q4Significance)}
                    className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] hover:bg-accent"
                  >
                    <Send size={11} aria-hidden="true" />
                    Push to Focus
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void pushToBoard(
                        `${book.title}: Action`,
                        adler.fourQuestions.q4Significance,
                      )
                    }
                    className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] hover:bg-accent"
                  >
                    <ListChecks size={11} aria-hidden="true" />
                    Push to Board
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {tab === "terms" ? (
          <div className="space-y-3">
            {/* Terms Glossary */}
            <form
              className="space-y-1.5 rounded-md border border-border bg-background/60 p-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (!termWord.trim() || !termMeaning.trim()) return;
                onUpdateAdler((cur) => ({
                  ...cur,
                  terms: [
                    {
                      id: `term-${Date.now()}`,
                      term: termWord.trim(),
                      meaning: termMeaning.trim(),
                      location: termLoc.trim() || adler.lastLocation,
                    },
                    ...cur.terms,
                  ],
                }));
                setTermWord("");
                setTermMeaning("");
                setTermLoc("");
              }}
            >
              <span className="font-semibold text-foreground">{labels.termsHeading}</span>
              <input
                value={termWord}
                onChange={(e) => setTermWord(e.target.value)}
                placeholder="Key term..."
                className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
              />
              <textarea
                rows={2}
                value={termMeaning}
                onChange={(e) => setTermMeaning(e.target.value)}
                placeholder="Author's meaning in your own words..."
                className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
              />
              <div className="flex gap-1">
                <input
                  value={termLoc}
                  onChange={(e) => setTermLoc(e.target.value)}
                  placeholder="Page / Ch."
                  className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 text-[11px]"
                />
                <button
                  type="submit"
                  disabled={!termWord.trim() || !termMeaning.trim()}
                  className="rounded bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground disabled:opacity-40"
                >
                  Add Term
                </button>
              </div>
            </form>

            {adler.terms.map((t) => (
              <div
                key={t.id}
                className="flex items-start justify-between gap-2 rounded border border-border bg-background/40 p-2"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-foreground">{t.term}</p>
                  <p className="text-muted-foreground">{t.meaning}</p>
                  {t.location ? (
                    <button
                      type="button"
                      onClick={() => onJumpLocation(t.location)}
                      className="font-mono text-[10px] text-primary hover:underline"
                    >
                      {t.location}
                    </button>
                  ) : null}
                </div>
                <button
                  type="button"
                  aria-label={`Delete term ${t.term}`}
                  onClick={() =>
                    onUpdateAdler((cur) => ({
                      ...cur,
                      terms: cur.terms.filter((x) => x.id !== t.id),
                    }))
                  }
                  className="rounded p-1 text-destructive hover:bg-destructive/10"
                >
                  <Trash2 size={11} aria-hidden="true" />
                </button>
              </div>
            ))}

            {/* Arguments Scratchpad */}
            <form
              className="space-y-1.5 rounded-md border border-border bg-background/60 p-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (!argPremise.trim() || !argConclusion.trim()) return;
                onUpdateAdler((cur) => ({
                  ...cur,
                  arguments: [
                    {
                      id: `arg-${Date.now()}`,
                      premise: argPremise.trim(),
                      conclusion: argConclusion.trim(),
                      location: argLoc.trim() || adler.lastLocation,
                    },
                    ...cur.arguments,
                  ],
                }));
                setArgPremise("");
                setArgConclusion("");
                setArgLoc("");
              }}
            >
              <span className="font-semibold text-foreground">{labels.argumentsHeading}</span>
              <input
                value={argPremise}
                onChange={(e) => setArgPremise(e.target.value)}
                placeholder={labels.premisePlaceholder}
                className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
              />
              <input
                value={argConclusion}
                onChange={(e) => setArgConclusion(e.target.value)}
                placeholder={labels.conclusionPlaceholder}
                className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
              />
              <button
                type="submit"
                disabled={!argPremise.trim() || !argConclusion.trim()}
                className="w-full rounded border border-border bg-background px-2.5 py-1 text-[11px] font-medium hover:bg-accent disabled:opacity-40"
              >
                Add Argument
              </button>
            </form>

            {adler.arguments.map((a) => (
              <div
                key={a.id}
                className="space-y-1 rounded border border-border bg-background/40 p-2"
              >
                <p>
                  <span className="font-medium text-muted-foreground">Premise:</span> {a.premise}
                </p>
                <p>
                  <span className="font-medium text-foreground">Conclusion:</span> {a.conclusion}
                </p>
                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      onAskAgent(
                        "study_coach",
                        `[Argument Check — "${book.title}"]\nPremise: ${a.premise}\nConclusion: ${a.conclusion}\n\nWhat hidden or omitted premise is the author relying on here?`,
                      )
                    }
                    className="inline-flex items-center gap-1 text-[10px] text-primary hover:underline"
                  >
                    <Sparkles size={10} aria-hidden="true" />
                    Ask {studyCoachLabel}: Hidden premises?
                  </button>
                  <button
                    type="button"
                    aria-label="Delete argument"
                    onClick={() =>
                      onUpdateAdler((cur) => ({
                        ...cur,
                        arguments: cur.arguments.filter((x) => x.id !== a.id),
                      }))
                    }
                    className="rounded p-1 text-destructive hover:bg-destructive/10"
                  >
                    <Trash2 size={11} aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {tab === "pins" ? (
          <div className="space-y-3">
            {/* Mark-to-Return Pins */}
            <form
              className="space-y-1.5 rounded-md border border-border bg-background/60 p-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (!pinLabel.trim()) return;
                onUpdateAdler((cur) => ({
                  ...cur,
                  returnPins: [
                    {
                      id: `pin-${Date.now()}`,
                      label: pinLabel.trim(),
                      location: defaultLocationForMode(isCalibreMode, pinLoc || adler.lastLocation),
                      resolved: false,
                      createdAt: new Date().toISOString().slice(0, 10),
                    },
                    ...cur.returnPins,
                  ],
                }));
                setPinLabel("");
                setPinLoc("");
              }}
            >
              <span className="flex items-center gap-1 font-semibold text-foreground">
                <Bookmark size={12} aria-hidden="true" />
                Return Pins (Superficial First Pass)
              </span>
              <input
                value={pinLabel}
                onChange={(e) => setPinLabel(e.target.value)}
                placeholder="Tough passage to revisit on Pass 2..."
                className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
              />
              <div className="flex gap-1">
                <input
                  value={pinLoc}
                  onChange={(e) => setPinLoc(e.target.value)}
                  placeholder="Page / Ch."
                  className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 text-[11px]"
                />
                <button
                  type="submit"
                  disabled={!pinLabel.trim()}
                  className="rounded bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground disabled:opacity-40"
                >
                  Drop Pin
                </button>
              </div>
            </form>

            {adler.returnPins.map((pin) => (
              <div
                key={pin.id}
                className="flex items-start justify-between gap-2 rounded border border-border bg-background/40 p-2"
              >
                <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2">
                  <input
                    type="checkbox"
                    checked={pin.resolved}
                    onChange={() =>
                      onUpdateAdler((cur) => ({
                        ...cur,
                        returnPins: cur.returnPins.map((p) =>
                          p.id === pin.id ? { ...p, resolved: !p.resolved } : p,
                        ),
                      }))
                    }
                    className="mt-0.5 h-3.5 w-3.5 accent-primary"
                  />
                  <div className="min-w-0">
                    <p className={pin.resolved ? "text-muted-foreground line-through" : "text-foreground"}>
                      {pin.label}
                    </p>
                    <button
                      type="button"
                      onClick={() => onJumpLocation(pin.location)}
                      className="font-mono text-[10px] text-primary hover:underline"
                    >
                      {pin.location}
                    </button>
                  </div>
                </label>
                <button
                  type="button"
                  aria-label="Delete return pin"
                  onClick={() =>
                    onUpdateAdler((cur) => ({
                      ...cur,
                      returnPins: cur.returnPins.filter((p) => p.id !== pin.id),
                    }))
                  }
                  className="rounded p-1 text-destructive hover:bg-destructive/10"
                >
                  <Trash2 size={11} aria-hidden="true" />
                </button>
              </div>
            ))}

            {/* 1-Sentence Recall Check & Quiet Sitting Log */}
            <form
              className="space-y-1.5 rounded-md border border-border bg-background/60 p-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (!recallText.trim()) return;
                const mins = Math.max(1, Math.min(600, Number(sittingMinutes) || 25));
                onUpdateAdler((cur) => ({
                  ...cur,
                  sittings: [
                    {
                      id: `sit-${Date.now()}`,
                      date: new Date().toISOString().slice(0, 10),
                      minutes: mins,
                      recall: recallText.trim(),
                      adlerLevel: cur.adlerLevel,
                    },
                    ...cur.sittings,
                  ],
                }));
                setRecallText("");
                pushToast("Reading sitting & recall logged.", "success");
              }}
            >
              <span className="font-semibold text-foreground">End-of-Sitting 1-Sentence Recall</span>
              <textarea
                rows={2}
                value={recallText}
                onChange={(e) => setRecallText(e.target.value)}
                placeholder="In 1-2 sentences, what was the author's main point in what you just read?"
                className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
              />
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={600}
                  aria-label="Sitting minutes"
                  value={sittingMinutes}
                  onChange={(e) => setSittingMinutes(e.target.value)}
                  className="w-16 rounded border border-border bg-background px-2 py-1 text-[11px]"
                />
                <span className="text-[11px] text-muted-foreground">min</span>
                <button
                  type="submit"
                  disabled={!recallText.trim()}
                  className="ml-auto rounded bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground disabled:opacity-40"
                >
                  Log Sitting
                </button>
              </div>
            </form>

            {adler.sittings.map((s) => (
              <div key={s.id} className="rounded border border-border bg-background/40 p-2">
                <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                  <span>
                    {s.date} · {s.minutes}m
                  </span>
                  <span className="capitalize">{s.adlerLevel}</span>
                </div>
                <p className="mt-0.5 text-foreground">{s.recall}</p>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
