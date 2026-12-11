import { useEffect, useMemo, useRef, useState } from "react";
import {
  Eye,
  EyeOff,
  GraduationCap,
  Loader2,
  RotateCcw,
  Sparkles,
  Square,
} from "lucide-react";
import { useDeskToast } from "@/components/ui/toast";
import { errorMessage, useDesk, type AgentSummary } from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { Markdown } from "@/markdown";
import { buildFeynmanTeachBackPrompt, parseFeynmanScorecard } from "./firstPrinciples";
import type { DocBuffer } from "./lyceumWorkspace";

type FeynmanTeachBackProps = {
  activeBuffer: DocBuffer | null;
  veiled: boolean;
  onToggleVeil: (veiled: boolean) => void;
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

export function FeynmanTeachBack({
  activeBuffer,
  veiled,
  onToggleVeil,
}: FeynmanTeachBackProps) {
  const desk = useDesk();
  const { pushToast } = useDeskToast();

  const [agents, setAgents] = useState<AgentSummary[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState<number | null>(null);
  const [explanation, setExplanation] = useState("");
  const [rawResult, setRawResult] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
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

  const scorecard = useMemo(
    () => (rawResult.trim() ? parseFeynmanScorecard(rawResult) : null),
    [rawResult],
  );

  async function handleGrade() {
    if (!activeBuffer) {
      pushToast("Open a note to teach back.", "info");
      return;
    }
    const sourceText = activeBuffer.body.trim();
    if (!sourceText) {
      pushToast("Active note is empty.", "info");
      return;
    }
    const userExplanation = explanation.trim();
    if (!userExplanation) {
      pushToast("Write your plain-language explanation first.", "info");
      return;
    }
    const agent = agents.find((a) => a.id === selectedAgentId) ?? agents[0];
    if (!agent) {
      pushToast("No Hermes agent configured.", "error");
      return;
    }

    const built = buildFeynmanTeachBackPrompt({
      noteTitle: activeBuffer.title,
      sourceText,
      userExplanation,
    });
    const turnId = `feynman-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const sessionId = `lyceum-feynman-${Date.now()}`;
    activeTurnRef.current = turnId;
    setRawResult("");
    setError(null);
    setStreaming(true);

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
            setRawResult((prev) => `${prev}${ev.text}`);
          } else if (ev.kind === "error") {
            setError(sanitizeDiagnosticsText(ev.text || "Stream error"));
            setStreaming(false);
          } else if (ev.kind === "done") {
            setStreaming(false);
          }
        },
      );
      setStreaming(false);
    } catch (err: unknown) {
      setError(sanitizeDiagnosticsText(errorMessage(err)));
      setStreaming(false);
    } finally {
      if (activeTurnRef.current === turnId) {
        activeTurnRef.current = null;
      }
    }
  }

  async function handleStop() {
    const turnId = activeTurnRef.current;
    if (!turnId) return;
    try {
      await desk.cancelAgentTurn(turnId);
    } catch {
      // Ignore if already ended
    }
    setStreaming(false);
  }

  async function handleAddGapToMastery() {
    if (!activeBuffer || !scorecard) return;
    const gapBody = [
      scorecard.missingLinks ? `Missing Links:\n${scorecard.missingLinks}` : "",
      scorecard.jargonCrutches ? `Jargon Crutches:\n${scorecard.jargonCrutches}` : "",
      scorecard.edgeCases ? `Edge Cases:\n${scorecard.edgeCases}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    const reference = (gapBody || scorecard.rawMarkdown).slice(0, 7500);
    try {
      await desk.upsertMasteryItem({
        title: `Teach-Back Gap: ${activeBuffer.title || "Note"}`.slice(0, 200),
        prompt: `Explain "${activeBuffer.title || "this topic"}" in plain language without jargon, covering the missing links and edge cases.`,
        referenceAnswer: reference,
        sourceRef: deriveSourceRef(activeBuffer),
        rung: 1,
      });
      pushToast("Added Teach-Back gap to Mastery Ladder.", "success");
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    }
  }

  return (
    <div className="space-y-3">
      <div className="space-y-2 rounded-md border border-border bg-background/60 p-2">
        <div className="flex items-center justify-between gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Feynman Teach-Back
          </span>
          <button
            type="button"
            onClick={() => onToggleVeil(!veiled)}
            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${
              veiled
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card hover:bg-accent"
            }`}
          >
            {veiled ? <Eye size={10} aria-hidden="true" /> : <EyeOff size={10} aria-hidden="true" />}
            {veiled ? "Unveil Note" : "Veil Note"}
          </button>
        </div>

        <p className="text-[10px] text-muted-foreground">
          Veil the active note, explain the core idea in plain language, and let Hermes grade your understanding.
        </p>

        {agents.length > 0 ? (
          <select
            aria-label="Select Hermes agent for Teach-Back grading"
            value={selectedAgentId ?? ""}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isInteger(n) && n > 0) setSelectedAgentId(n);
            }}
            className="w-full rounded border border-border bg-background px-1.5 py-1 text-[11px]"
          >
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                Grader: {a.name}
              </option>
            ))}
          </select>
        ) : (
          <p className="text-[10px] text-muted-foreground">No Hermes agent configured.</p>
        )}

        <textarea
          rows={6}
          value={explanation}
          onChange={(e) => setExplanation(e.target.value)}
          placeholder="Explain this note as if teaching a sharp beginner — no jargon crutches..."
          className="w-full rounded border border-border bg-background p-2 text-xs outline-none focus:border-primary"
        />

        <div className="flex items-center gap-1.5">
          {streaming ? (
            <button
              type="button"
              onClick={() => void handleStop()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1 text-[11px] font-medium text-destructive hover:bg-destructive/20"
            >
              <Square size={11} aria-hidden="true" />
              Stop Grading
            </button>
          ) : (
            <button
              type="button"
              disabled={!activeBuffer || !explanation.trim() || agents.length === 0}
              onClick={() => void handleGrade()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
            >
              <Sparkles size={11} aria-hidden="true" />
              Grade Teach-Back
            </button>
          )}
        </div>
      </div>

      {streaming && !rawResult ? (
        <div className="flex items-center gap-1.5 rounded border border-border bg-background/60 p-2 text-[11px] text-muted-foreground">
          <Loader2 size={12} className="animate-spin" aria-hidden="true" />
          <span>Evaluating clarity, jargon, missing links &amp; edge cases…</span>
        </div>
      ) : null}

      {error ? (
        <div className="flex items-center justify-between gap-2 rounded border border-destructive/40 bg-destructive/10 p-2 text-[11px] text-destructive">
          <span className="min-w-0 break-words">{error}</span>
          <button
            type="button"
            onClick={() => void handleGrade()}
            className="inline-flex shrink-0 items-center gap-1 rounded border border-destructive/40 px-1.5 py-0.5 text-[10px] hover:bg-destructive/20"
          >
            <RotateCcw size={10} aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : null}

      {scorecard ? (
        <div className="space-y-2 rounded-md border border-border bg-background/80 p-2 text-[11px]">
          <div className="flex items-center justify-between gap-1">
            <span className="font-semibold text-foreground">Feynman Scorecard</span>
            {!streaming ? (
              <button
                type="button"
                onClick={() => void handleAddGapToMastery()}
                className="inline-flex items-center gap-1 rounded border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/20"
              >
                <GraduationCap size={10} aria-hidden="true" />
                Add Gap to Mastery
              </button>
            ) : null}
          </div>

          {scorecard.structured ? (
            <div className="space-y-2">
              {scorecard.clarity ? (
                <div className="rounded border border-border/60 bg-card/70 p-1.5">
                  <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
                    Clarity
                  </div>
                  <Markdown source={scorecard.clarity} />
                </div>
              ) : null}
              {scorecard.jargonCrutches ? (
                <div className="rounded border border-border/60 bg-card/70 p-1.5">
                  <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-600 dark:text-amber-400">
                    Jargon Crutches
                  </div>
                  <Markdown source={scorecard.jargonCrutches} />
                </div>
              ) : null}
              {scorecard.missingLinks ? (
                <div className="rounded border border-border/60 bg-card/70 p-1.5">
                  <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-rose-600 dark:text-rose-400">
                    Missing Links
                  </div>
                  <Markdown source={scorecard.missingLinks} />
                </div>
              ) : null}
              {scorecard.edgeCases ? (
                <div className="rounded border border-border/60 bg-card/70 p-1.5">
                  <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
                    Edge Cases
                  </div>
                  <Markdown source={scorecard.edgeCases} />
                </div>
              ) : null}
            </div>
          ) : (
            <div className="prose prose-xs max-w-none break-words text-foreground">
              <Markdown source={scorecard.rawMarkdown} />
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
