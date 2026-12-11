import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Compass,
  FilePlus2,
  GraduationCap,
  Kanban,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import { createBoardCardWithDescription } from "@/boards/BoardTargetPicker";
import { useDeskToast } from "@/components/ui/toast";
import {
  errorMessage,
  useDesk,
  type AgentSummary,
  type BoardRecord,
} from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { Markdown } from "@/markdown";
import {
  buildPhilosophicalLensPrompt,
  buildSocraticStripPrompt,
  PHILOSOPHICAL_LENSES,
  type PhilosophicalLensId,
} from "./firstPrinciples";
import type { DocBuffer } from "./lyceumWorkspace";

type MarginCard = {
  id: string;
  turnId: string;
  label: string;
  agentName: string;
  lensKind: PhilosophicalLensId | "socratic";
  content: string;
  streaming: boolean;
  error: string | null;
  collapsed: boolean;
};

type FirstPrinciplesRailProps = {
  activeBuffer: DocBuffer | null;
  boards: ReadonlyArray<BoardRecord>;
  onCreateTemplateNote: (templateId: "axiom-canvas" | "decision-journal") => void;
  onAppendToActiveNote: (markdown: string) => void;
};

function deriveSourceRef(buf: DocBuffer | null): string {
  if (!buf) return "";
  if (buf.ref.kind === "vault") {
    const clean = buf.ref.relPath.replace(/^\/+/, "");
    if (clean.length > 0 && clean.length <= 480 && !clean.includes("..") && !clean.includes("\\")) {
      return `note:${clean}`;
    }
  }
  return "";
}

export function FirstPrinciplesRail({
  activeBuffer,
  boards,
  onCreateTemplateNote,
  onAppendToActiveNote,
}: FirstPrinciplesRailProps) {
  const desk = useDesk();
  const { pushToast } = useDeskToast();

  const [agents, setAgents] = useState<AgentSummary[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState<number | null>(null);
  const [cards, setCards] = useState<MarginCard[]>([]);
  const activeTurnRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void desk
      .listAgents()
      .then((list) => {
        if (cancelled) return;
        setAgents(list);
        setSelectedAgentId((prev) =>
          prev !== null && list.some((a) => a.id === prev) ? prev : (list[0]?.id ?? null),
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [desk]);

  async function runLens(kind: PhilosophicalLensId | "socratic") {
    if (!activeBuffer) {
      pushToast("Open a note first to run a lens.", "info");
      return;
    }
    const text = activeBuffer.body.trim();
    if (!text) {
      pushToast("Add some text to the note before running a lens.", "info");
      return;
    }
    const agent = agents.find((a) => a.id === selectedAgentId) ?? agents[0];
    if (!agent) {
      pushToast("No Hermes agent configured. Add an agent in Chat or Settings first.", "error");
      return;
    }

    const built =
      kind === "socratic"
        ? buildSocraticStripPrompt({ noteTitle: activeBuffer.title, noteText: text })
        : buildPhilosophicalLensPrompt({
            lensId: kind,
            noteTitle: activeBuffer.title,
            noteText: text,
          });
    const label =
      kind === "socratic"
        ? "Socratic Strip"
        : (PHILOSOPHICAL_LENSES.find((l) => l.id === kind)?.label ?? "Lens");

    const cardId = `lens-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const turnId = `fp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const sessionId = `lyceum-fp-${Date.now()}`;
    activeTurnRef.current = turnId;

    setCards((prev) => [
      {
        id: cardId,
        turnId,
        label,
        agentName: agent.name,
        lensKind: kind,
        content: "",
        streaming: true,
        error: null,
        collapsed: false,
      },
      ...prev.slice(0, 11),
    ]);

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
            setCards((prev) =>
              prev.map((c) => (c.id === cardId ? { ...c, content: `${c.content}${ev.text}` } : c)),
            );
          } else if (ev.kind === "error") {
            setCards((prev) =>
              prev.map((c) =>
                c.id === cardId
                  ? { ...c, streaming: false, error: sanitizeDiagnosticsText(ev.text || "Stream error") }
                  : c,
              ),
            );
          } else if (ev.kind === "done") {
            setCards((prev) =>
              prev.map((c) => (c.id === cardId ? { ...c, streaming: false } : c)),
            );
          }
        },
      );
      setCards((prev) =>
        prev.map((c) => (c.id === cardId ? { ...c, streaming: false } : c)),
      );
    } catch (err: unknown) {
      const msg = sanitizeDiagnosticsText(errorMessage(err));
      setCards((prev) =>
        prev.map((c) => (c.id === cardId ? { ...c, streaming: false, error: msg } : c)),
      );
    } finally {
      if (activeTurnRef.current === turnId) {
        activeTurnRef.current = null;
      }
    }
  }

  async function stopCard(card: MarginCard) {
    try {
      await desk.cancelAgentTurn(card.turnId);
    } catch {
      // Turn may have already finished
    }
    setCards((prev) =>
      prev.map((c) => (c.id === card.id ? { ...c, streaming: false } : c)),
    );
  }

  async function handleCreateBoardCard(card: MarginCard) {
    const targetBoard = boards[0];
    if (!targetBoard) {
      pushToast("No board available.", "error");
      return;
    }
    try {
      const cols = await desk.listColumns(targetBoard.id);
      const firstCol = cols[0];
      if (!firstCol) {
        pushToast("Board has no columns.", "error");
        return;
      }
      const title = `[${card.label}] ${activeBuffer?.title || "Lyceum Note"}`.slice(0, 120);
      await createBoardCardWithDescription(desk, targetBoard.id, firstCol.id, title, card.content);
      pushToast(`Created card on ${targetBoard.name}.`, "success");
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    }
  }

  async function handleAddMastery(card: MarginCard) {
    try {
      const title = `${card.label}: ${activeBuffer?.title || "First Principles"}`.slice(0, 200);
      const prompt = `Apply "${card.label}" to "${activeBuffer?.title || "this concept"}": what are the key insights or failure modes?`;
      await desk.upsertMasteryItem({
        title,
        prompt,
        referenceAnswer: card.content.slice(0, 7500),
        sourceRef: deriveSourceRef(activeBuffer),
        rung: 2,
      });
      pushToast("Added to 4-Rung Mastery Ladder.", "success");
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    }
  }

  return (
    <div className="space-y-3">
      {/* 1-Click First Principles Templates */}
      <div className="space-y-1.5 rounded-md border border-border bg-background/60 p-2">
        <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          <FilePlus2 size={11} aria-hidden="true" />
          First Principles Templates
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onCreateTemplateNote("axiom-canvas")}
            className="inline-flex items-center justify-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-medium hover:bg-accent"
          >
            <Plus size={11} aria-hidden="true" />
            Axiom Canvas
          </button>
          <button
            type="button"
            onClick={() => onCreateTemplateNote("decision-journal")}
            className="inline-flex items-center justify-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-medium hover:bg-accent"
          >
            <Plus size={11} aria-hidden="true" />
            Decision Entry
          </button>
        </div>
      </div>

      {/* Agent Selector + 5 Philosophical Lenses + Socratic Strip */}
      <div className="space-y-2 rounded-md border border-border bg-background/60 p-2">
        <div className="flex items-center justify-between gap-1.5">
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            <Compass size={11} aria-hidden="true" />
            Philosophical Lenses
          </span>
          {agents.length > 0 ? (
            <select
              aria-label="Select Hermes agent for lenses"
              value={selectedAgentId ?? ""}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isInteger(n) && n > 0) setSelectedAgentId(n);
              }}
              className="max-w-28 truncate rounded border border-border bg-background px-1.5 py-0.5 text-[10px]"
            >
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-[10px] text-muted-foreground">No agent</span>
          )}
        </div>

        <div className="flex flex-wrap gap-1">
          {PHILOSOPHICAL_LENSES.map((lens) => (
            <button
              key={lens.id}
              type="button"
              title={lens.description}
              disabled={!activeBuffer || agents.length === 0}
              onClick={() => void runLens(lens.id)}
              className="rounded border border-border bg-card px-2 py-1 text-[11px] font-medium hover:bg-accent disabled:opacity-40"
            >
              {lens.shortLabel}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={!activeBuffer || agents.length === 0}
          onClick={() => void runLens("socratic")}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
        >
          <Sparkles size={11} aria-hidden="true" />
          Socratic Strip (Expose Conventions)
        </button>
        <p className="text-[10px] text-muted-foreground">
          Ephemeral council turns — never pollutes 1-on-1 chat or edits your note until you click Promote.
        </p>
      </div>

      {/* Dialectical Margin Cards */}
      <div className="space-y-2">
        {cards.length === 0 ? (
          <p className="text-[11px] text-muted-foreground">
            Run a lens or Socratic Strip to generate a Dialectical Margin Card for the active note.
          </p>
        ) : (
          cards.map((card) => (
            <div
              key={card.id}
              className="rounded-md border border-border bg-background/80 text-[11px]"
            >
              <div className="flex items-center justify-between gap-1 border-b border-border/60 px-2 py-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setCards((prev) =>
                      prev.map((c) => (c.id === card.id ? { ...c, collapsed: !c.collapsed } : c)),
                    )
                  }
                  className="flex min-w-0 flex-1 items-center gap-1 text-left font-semibold text-foreground"
                >
                  {card.collapsed ? (
                    <ChevronRight size={12} aria-hidden="true" />
                  ) : (
                    <ChevronDown size={12} aria-hidden="true" />
                  )}
                  <span className="truncate">{card.label}</span>
                  <span className="text-[10px] font-normal text-muted-foreground">
                    · {card.agentName}
                  </span>
                </button>
                <div className="flex items-center gap-1">
                  {card.streaming ? (
                    <button
                      type="button"
                      aria-label="Stop lens stream"
                      onClick={() => void stopCard(card)}
                      className="inline-flex items-center gap-1 rounded border border-destructive/40 bg-destructive/10 px-1.5 py-0.5 text-[10px] text-destructive hover:bg-destructive/20"
                    >
                      <Square size={9} aria-hidden="true" />
                      Stop
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label="Dismiss margin card"
                      onClick={() => setCards((prev) => prev.filter((c) => c.id !== card.id))}
                      className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                      <Trash2 size={11} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              {!card.collapsed ? (
                <div className="space-y-2 p-2">
                  {card.streaming && !card.content ? (
                    <div className="flex items-center gap-1.5 text-muted-foreground">
                      <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                      <span>Analyzing through {card.label}…</span>
                    </div>
                  ) : null}

                  {card.error ? (
                    <div className="flex items-center justify-between gap-2 rounded border border-destructive/40 bg-destructive/10 p-1.5 text-[10px] text-destructive">
                      <span className="min-w-0 break-words">{card.error}</span>
                      <button
                        type="button"
                        onClick={() => void runLens(card.lensKind)}
                        className="inline-flex shrink-0 items-center gap-1 rounded border border-destructive/40 px-1.5 py-0.5 hover:bg-destructive/20"
                      >
                        <RotateCcw size={10} aria-hidden="true" />
                        Retry
                      </button>
                    </div>
                  ) : null}

                  {card.content ? (
                    <div className="prose prose-xs max-w-none break-words text-foreground">
                      <Markdown source={card.content} />
                    </div>
                  ) : null}

                  {!card.streaming && card.content ? (
                    <div className="flex flex-wrap gap-1 border-t border-border/60 pt-1.5">
                      <button
                        type="button"
                        disabled={!activeBuffer || activeBuffer.readOnly}
                        onClick={() =>
                          onAppendToActiveNote(
                            `\n\n### ${card.label} (${card.agentName})\n\n${card.content.trim()}\n`,
                          )
                        }
                        className="inline-flex items-center gap-1 rounded border border-border bg-card px-1.5 py-0.5 text-[10px] font-medium hover:bg-accent disabled:opacity-40"
                      >
                        <Plus size={10} aria-hidden="true" />
                        Promote to Note
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCreateBoardCard(card)}
                        className="inline-flex items-center gap-1 rounded border border-border bg-card px-1.5 py-0.5 text-[10px] font-medium hover:bg-accent"
                      >
                        <Kanban size={10} aria-hidden="true" />
                        Board Card
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAddMastery(card)}
                        className="inline-flex items-center gap-1 rounded border border-border bg-card px-1.5 py-0.5 text-[10px] font-medium hover:bg-accent"
                      >
                        <GraduationCap size={10} aria-hidden="true" />
                        Mastery
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
