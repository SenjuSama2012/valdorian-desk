import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Bot,
  FileText,
  History,
  KanbanSquare,
  Plus,
  Scale,
  Send,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { useDeskToast } from "@/components/ui/toast";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { errorMessage, useDesk, type AgentSummary } from "@/desk";
import { FactionCorners, FactionDivider, hasFactionSkin } from "@/faction/FactionSeam";
import type { PaintId } from "@/look";
import { ChatMessageBody } from "./ChatMessageBody";
import {
  emptyCouncilSeatState,
  MAX_COUNCIL_HISTORY,
  resolveCouncilLensLabel,
  ROLE_LENS_PRESETS,
  useCouncilSnapshot,
  useCouncilStore,
} from "./councilStore";
import {
  deleteCustomPlaybook,
  listAllPlaybooks,
  renderPlaybookPrompt,
  upsertCustomPlaybook,
  type AgentPlaybook,
} from "./agentPlaybooks";

function formatElapsed(ms: number): string {
  if (ms <= 0) return "0.0s";
  return `${(ms / 1000).toFixed(1)}s`;
}

function slugifyTitle(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "council-verdict";
}

function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function ConclaveCouncil({
  agents,
  paint,
}: {
  agents: readonly AgentSummary[];
  paint: PaintId;
}) {
  const desk = useDesk();
  const { pushToast } = useDeskToast();
  const councilStore = useCouncilStore();
  const council = useCouncilSnapshot();
  const { seats, seatStates, prompt, lastPrompt, synthesizerAgentId, verdict, recentRuns } = council;

  const [promoting, setPromoting] = useState<"note" | "card" | null>(null);

  // Playbooks picker state
  const [playbooksOpen, setPlaybooksOpen] = useState(false);
  const [playbooks, setPlaybooks] = useState<AgentPlaybook[]>(() => listAllPlaybooks());
  const [newPlaybookLabel, setNewPlaybookLabel] = useState("");
  const [newPlaybookPrompt, setNewPlaybookPrompt] = useState("");
  const [playbookError, setPlaybookError] = useState<string | null>(null);
  const [confirmDeletePlaybookId, setConfirmDeletePlaybookId] = useState<string | null>(null);

  useEffect(() => {
    councilStore.ensureSeatsFromAgents(agents);
  }, [agents, councilStore]);

  const effectiveSynthesizerId = useMemo(() => {
    if (synthesizerAgentId !== null && agents.some((a) => a.id === synthesizerAgentId)) {
      return synthesizerAgentId;
    }
    return agents[0]?.id ?? null;
  }, [synthesizerAgentId, agents]);

  const anySeatStreaming = useMemo(
    () => seats.some((s) => seatStates[s.id]?.status === "streaming"),
    [seats, seatStates],
  );
  const anyBusy = anySeatStreaming || verdict.status === "streaming";

  const completedSeatCount = useMemo(
    () =>
      seats.filter((s) => {
        const st = seatStates[s.id];
        return st && st.content.trim().length > 0 && st.status !== "streaming";
      }).length,
    [seats, seatStates],
  );

  const stopSeat = useCallback(
    async (seatId: string) => {
      try {
        await councilStore.stopSeat(seatId);
      } catch (err: unknown) {
        pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
      }
    },
    [councilStore, pushToast],
  );

  const stopVerdict = useCallback(async () => {
    try {
      await councilStore.stopVerdict();
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    }
  }, [councilStore, pushToast]);

  const stopRun = useCallback(async () => {
    try {
      await councilStore.stopAllActiveTurns();
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    }
  }, [councilStore, pushToast]);

  const runCouncil = useCallback(async () => {
    const res = await councilStore.runCouncil(agents);
    if (!res.ok) {
      pushToast(res.error, "error");
    }
  }, [councilStore, agents, pushToast]);

  const synthesizeVerdict = useCallback(async () => {
    await councilStore.synthesizeVerdict(agents);
  }, [councilStore, agents]);

  const buildPromotionMarkdown = useCallback(() => {
    const sections: string[] = [
      `# Council Critique — ${todayIsoDate()}`,
      "",
      "## Prompt",
      lastPrompt || prompt.trim(),
    ];
    if (verdict.content.trim()) {
      sections.push("", "## Synthesized Verdict", verdict.content.trim());
    }
    seats.forEach((seat, idx) => {
      const st = seatStates[seat.id];
      if (!st || !st.content.trim()) return;
      const agentName =
        agents.find((a) => a.id === (seat.agentId ?? agents[0]?.id))?.name ?? `Seat ${idx + 1}`;
      sections.push(
        "",
        `## Seat ${idx + 1}: ${agentName} (${resolveCouncilLensLabel(seat)})`,
        st.content.trim(),
      );
    });
    return sections.join("\n");
  }, [lastPrompt, prompt, verdict.content, seats, seatStates, agents]);

  const promoteToLyceumNote = useCallback(async () => {
    if (promoting !== null) return;
    const body = buildPromotionMarkdown();
    const title = `Council: ${(lastPrompt || prompt).trim().slice(0, 60) || "Verdict"}`;
    setPromoting("note");
    try {
      const vaults = await desk.vaultListMounted().catch(() => []);
      const writable = vaults.find((v) => !v.read_only);
      if (writable) {
        const relPath = `council/${todayIsoDate()}-${slugifyTitle(lastPrompt || prompt)}.md`;
        await desk.vaultWriteNote(writable.id, relPath, body);
        pushToast(`Saved Council Verdict to ${writable.name}/${relPath}.`, "success");
      } else {
        await desk.saveDraftMeta(null, title, body, "Council", ["council"]);
        pushToast("Saved Council Verdict as a Lyceum draft.", "success");
      }
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    } finally {
      setPromoting(null);
    }
  }, [promoting, buildPromotionMarkdown, lastPrompt, prompt, desk, pushToast]);

  const promoteToBoardCard = useCallback(async () => {
    if (promoting !== null) return;
    const body = verdict.content.trim() || buildPromotionMarkdown();
    const title = `Council: ${(lastPrompt || prompt).trim().slice(0, 72) || "Verdict"}`;
    setPromoting("card");
    try {
      const boards = await desk.listBoards();
      const targetBoard = boards[0];
      if (!targetBoard) {
        pushToast("Create a board first to promote a Council Verdict.", "error");
        return;
      }
      const columns = await desk.listColumns(targetBoard.id);
      const targetCol = columns[0];
      if (!targetCol) {
        pushToast(`Board "${targetBoard.name}" has no columns.`, "error");
        return;
      }
      await desk.addBoardCardWithDetails(targetBoard.id, targetCol.id, title, body, null);
      pushToast(`Created card in ${targetBoard.name} → ${targetCol.name}.`, "success");
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    } finally {
      setPromoting(null);
    }
  }, [promoting, verdict.content, buildPromotionMarkdown, lastPrompt, prompt, desk, pushToast]);

  function handleSavePlaybook() {
    setPlaybookError(null);
    const res = upsertCustomPlaybook({ label: newPlaybookLabel, prompt: newPlaybookPrompt });
    if (!res.ok) {
      setPlaybookError(res.error);
      return;
    }
    setPlaybooks(listAllPlaybooks());
    setNewPlaybookLabel("");
    setNewPlaybookPrompt("");
    pushToast(`Saved playbook "${res.playbook.label}".`, "success");
  }

  function handleDeletePlaybook(id: string) {
    deleteCustomPlaybook(id);
    setPlaybooks(listAllPlaybooks());
  }

  function applyPlaybook(pb: AgentPlaybook) {
    councilStore.setPrompt(renderPlaybookPrompt(pb, prompt));
    setPlaybooksOpen(false);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4 space-y-4">
      {/* Seat Configuration Bar */}
      <div
        className={`relative rounded-[var(--desk-radius)] border border-border bg-card/80 p-3.5 space-y-3 ${
          hasFactionSkin(paint) ? "faction-framed" : ""
        }`}
      >
        <FactionCorners paint={paint} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Scale
              size={14}
              className={hasFactionSkin(paint) ? "text-[var(--desk-ornament)]" : "text-primary"}
              aria-hidden="true"
            />
            <h2
              className={`text-xs font-semibold text-foreground ${
                hasFactionSkin(paint) ? "faction-masthead" : ""
              }`}
            >
              Council Seats ({seats.length}/3)
            </h2>
            <span className="text-[11px] text-muted-foreground">
              Ephemeral parallel critique · zero chat history mutation
            </span>
          </div>
          {seats.length < 3 ? (
            <button
              type="button"
              disabled={anyBusy}
              onClick={() => councilStore.addThirdSeat(agents)}
              className="inline-flex items-center gap-1 rounded-[var(--desk-radius)] border border-border bg-background px-2 py-1 text-[11px] font-medium hover:bg-accent disabled:opacity-40"
            >
              <Plus size={11} aria-hidden="true" />
              Add 3rd Seat
            </button>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
          {seats.map((seat, idx) => (
            <div
              key={seat.id}
              className="flex flex-col gap-2 rounded border border-border/80 bg-background/60 p-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Seat {idx + 1}
                </span>
                {seats.length > 2 ? (
                  <button
                    type="button"
                    disabled={anyBusy}
                    aria-label={`Remove seat ${idx + 1}`}
                    onClick={() => councilStore.removeSeat(seat.id)}
                    className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-destructive disabled:opacity-40"
                  >
                    <X size={11} aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <select
                  aria-label={`Seat ${idx + 1} agent`}
                  disabled={anyBusy || agents.length === 0}
                  value={seat.agentId ?? agents[0]?.id ?? ""}
                  onChange={(e) => {
                    const parsed = Number(e.currentTarget.value);
                    if (Number.isInteger(parsed) && parsed > 0) {
                      councilStore.updateSeat(seat.id, { agentId: parsed });
                    }
                  }}
                  className="rounded border border-border bg-card px-2 py-1 text-[11px] text-foreground outline-none focus:border-primary"
                >
                  {agents.length === 0 ? (
                    <option value="">No agents</option>
                  ) : (
                    agents.map((agent) => (
                      <option key={agent.id} value={agent.id}>
                        {agent.name}
                      </option>
                    ))
                  )}
                </select>

                <select
                  aria-label={`Seat ${idx + 1} role lens`}
                  disabled={anyBusy}
                  value={seat.lensPreset}
                  onChange={(e) => {
                    const val = e.currentTarget.value;
                    if (
                      val === "Architect" ||
                      val === "Skeptic" ||
                      val === "First-Principles" ||
                      val === "Custom"
                    ) {
                      councilStore.updateSeat(seat.id, { lensPreset: val });
                    }
                  }}
                  className="rounded border border-border bg-card px-2 py-1 text-[11px] text-foreground outline-none focus:border-primary"
                >
                  {ROLE_LENS_PRESETS.map((lens) => (
                    <option key={lens} value={lens}>
                      {lens}
                    </option>
                  ))}
                </select>
              </div>

              {seat.lensPreset === "Custom" ? (
                <input
                  type="text"
                  disabled={anyBusy}
                  maxLength={120}
                  value={seat.customLens}
                  onChange={(e) => councilStore.updateSeat(seat.id, { customLens: e.currentTarget.value })}
                  placeholder="Custom lens (e.g., Security Auditor)…"
                  aria-label={`Seat ${idx + 1} custom lens`}
                  className="rounded border border-border bg-card px-2 py-1 text-[11px] text-foreground outline-none focus:border-primary"
                />
              ) : null}
            </div>
          ))}
        </div>

        {/* Prompt Composer + Playbooks */}
        <div className="space-y-2">
          <textarea
            rows={3}
            disabled={anyBusy}
            value={prompt}
            onChange={(e) => councilStore.setPrompt(e.currentTarget.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                void runCouncil();
              }
            }}
            placeholder="Pose a design, decision, or claim to the Council… (Ctrl+Enter to convene)"
            aria-label="Council prompt"
            className="w-full resize-y rounded-[var(--desk-radius)] border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-primary"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative">
              <button
                type="button"
                aria-expanded={playbooksOpen}
                onClick={() => setPlaybooksOpen((open) => !open)}
                className="inline-flex items-center gap-1.5 rounded-[var(--desk-radius)] border border-border bg-background px-2.5 py-1.5 text-[11px] font-medium hover:bg-accent"
              >
                <BookOpen size={12} aria-hidden="true" />
                Playbooks ({playbooks.length})
              </button>
            </div>

            <div className="flex items-center gap-2">
              {anyBusy ? (
                <button
                  type="button"
                  onClick={() => void stopRun()}
                  className="inline-flex items-center gap-1.5 rounded-[var(--desk-radius)] border border-destructive/50 bg-destructive/10 px-3 py-1.5 text-[11px] font-medium text-destructive hover:bg-destructive/20"
                >
                  <Square size={12} aria-hidden="true" />
                  Stop Run
                </button>
              ) : null}
              <button
                type="button"
                disabled={anyBusy || prompt.trim().length === 0 || agents.length === 0}
                onClick={() => void runCouncil()}
                className="inline-flex items-center gap-1.5 rounded-[var(--desk-radius)] bg-primary px-3 py-1.5 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
              >
                <Send size={12} aria-hidden="true" />
                {anySeatStreaming ? "Convening…" : "Convene Council"}
              </button>
            </div>
          </div>

          {recentRuns.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2">
              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                <History size={11} aria-hidden="true" />
                Recent Runs ({recentRuns.length}/{MAX_COUNCIL_HISTORY}):
              </span>
              {recentRuns.map((entry) => {
                const isActiveRun = council.activeRunId === entry.id;
                const snippet =
                  entry.prompt.length > 36 ? `${entry.prompt.slice(0, 36)}…` : entry.prompt;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    disabled={anyBusy}
                    aria-pressed={isActiveRun}
                    onClick={() => councilStore.loadHistoryRun(entry.id)}
                    title={entry.prompt}
                    className={`max-w-[200px] truncate rounded border px-2 py-0.5 text-[10px] transition-colors disabled:opacity-40 ${
                      isActiveRun
                        ? "border-primary bg-primary/15 font-medium text-foreground"
                        : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
                    }`}
                  >
                    {snippet}
                  </button>
                );
              })}
            </div>
          ) : null}

          {playbooksOpen ? (
            <div className="space-y-2.5 rounded-[var(--desk-radius)] border border-border bg-background/90 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-foreground">
                  Agent Playbooks
                </span>
                <button
                  type="button"
                  aria-label="Close playbooks"
                  onClick={() => setPlaybooksOpen(false)}
                  className="rounded p-0.5 text-muted-foreground hover:bg-accent"
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {playbooks.map((pb) => (
                  <div
                    key={pb.id}
                    className="flex items-center justify-between gap-1.5 rounded border border-border/80 bg-card px-2.5 py-1.5"
                  >
                    <button
                      type="button"
                      onClick={() => applyPlaybook(pb)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate text-[11px] font-medium text-foreground">
                        {pb.label}
                      </div>
                      <div className="truncate text-[10px] text-muted-foreground">{pb.prompt}</div>
                    </button>
                    {!pb.builtin ? (
                      confirmDeletePlaybookId === pb.id ? (
                        <span className="inline-flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeletePlaybookId(null);
                              handleDeletePlaybook(pb.id);
                            }}
                            className="rounded border border-destructive bg-destructive px-1.5 py-0.5 text-[10px] font-medium text-destructive-foreground hover:opacity-90"
                          >
                            Confirm?
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePlaybookId(null)}
                            className="rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent"
                          >
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Delete playbook ${pb.label}`}
                          onClick={() => setConfirmDeletePlaybookId(pb.id)}
                          className="rounded p-1 text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 size={11} aria-hidden="true" />
                        </button>
                      )
                    ) : null}
                  </div>
                ))}
              </div>
              <div className="space-y-1.5 border-t border-border/60 pt-2">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  New Custom Playbook
                </div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                  <input
                    type="text"
                    maxLength={120}
                    value={newPlaybookLabel}
                    onChange={(e) => setNewPlaybookLabel(e.currentTarget.value)}
                    placeholder="Label…"
                    aria-label="New playbook label"
                    className="rounded border border-border bg-card px-2 py-1 text-[11px] outline-none focus:border-primary"
                  />
                  <input
                    type="text"
                    maxLength={4000}
                    value={newPlaybookPrompt}
                    onChange={(e) => setNewPlaybookPrompt(e.currentTarget.value)}
                    placeholder="Prompt instruction…"
                    aria-label="New playbook prompt"
                    className="rounded border border-border bg-card px-2 py-1 text-[11px] outline-none focus:border-primary sm:col-span-2"
                  />
                </div>
                {playbookError ? (
                  <p role="alert" className="text-[11px] text-destructive">
                    {playbookError}
                  </p>
                ) : null}
                <button
                  type="button"
                  onClick={handleSavePlaybook}
                  className="inline-flex items-center gap-1 rounded border border-border bg-card px-2.5 py-1 text-[11px] font-medium hover:bg-accent"
                >
                  <Plus size={11} aria-hidden="true" />
                  Save Playbook
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* Parallel Seat Columns */}
      <div
        className={`grid grid-cols-1 gap-3 ${
          seats.length === 3 ? "md:grid-cols-3" : "md:grid-cols-2"
        }`}
      >
        {seats.map((seat, idx) => {
          const st = seatStates[seat.id] ?? emptyCouncilSeatState(seat.id);
          const agent = agents.find((a) => a.id === (seat.agentId ?? agents[0]?.id));
          const lensLabel = resolveCouncilLensLabel(seat);
          return (
            <section
              key={seat.id}
              aria-label={`Council seat ${idx + 1}: ${agent?.name ?? "Agent"}`}
              className={`relative flex min-h-[240px] flex-col rounded-[var(--desk-radius)] border border-border bg-card/90 ${
                hasFactionSkin(paint) ? "faction-framed" : ""
              }`}
            >
              <header className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Bot size={12} className="shrink-0 text-primary" aria-hidden="true" />
                    <span className="truncate font-semibold text-foreground">
                      {agent?.name ?? `Seat ${idx + 1}`}
                    </span>
                    <span className="rounded border border-border/70 bg-muted/60 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                      {lensLabel}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 font-mono text-[10px] text-muted-foreground">
                    <span>{st.status}</span>
                    {st.elapsedMs > 0 ? <span>{formatElapsed(st.elapsedMs)}</span> : null}
                    {st.promptTokens > 0 || st.completionTokens > 0 ? (
                      <span>
                        {st.promptTokens}↑ / {st.completionTokens}↓ tok
                      </span>
                    ) : null}
                  </div>
                </div>

                {st.status === "streaming" ? (
                  <button
                    type="button"
                    onClick={() => void stopSeat(seat.id)}
                    className="inline-flex shrink-0 items-center gap-1 rounded border border-destructive/40 bg-destructive/10 px-2 py-1 text-[10px] font-medium text-destructive hover:bg-destructive/20"
                  >
                    <Square size={10} aria-hidden="true" />
                    Stop
                  </button>
                ) : null}
              </header>

              <div className="min-h-0 flex-1 overflow-y-auto p-3">
                {st.error ? (
                  <p
                    role="alert"
                    className="rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive"
                  >
                    {st.error}
                  </p>
                ) : st.content.length > 0 ? (
                  <ChatMessageBody content={st.content} />
                ) : st.status === "streaming" ? (
                  <p className="animate-pulse text-[11px] text-muted-foreground">
                    Streaming critique…
                  </p>
                ) : (
                  <p className="text-[11px] text-muted-foreground">
                    Waiting for prompt.
                  </p>
                )}
              </div>
            </section>
          );
        })}
      </div>

      <FactionDivider paint={paint} />

      {/* Synthesis Verdict & Promotion Bar */}
      <section
        aria-label="Synthesized Verdict"
        className={`relative rounded-[var(--desk-radius)] border border-border bg-card p-3.5 space-y-3 ${
          hasFactionSkin(paint) ? "faction-framed" : ""
        }`}
      >
        <FactionCorners paint={paint} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles
              size={14}
              className={hasFactionSkin(paint) ? "text-[var(--desk-ornament)]" : "text-primary"}
              aria-hidden="true"
            />
            <h3
              className={`text-xs font-semibold text-foreground ${
                hasFactionSkin(paint) ? "faction-masthead" : ""
              }`}
            >
              Synthesized Verdict
            </h3>
            {verdict.elapsedMs > 0 ? (
              <span className="font-mono text-[10px] text-muted-foreground">
                {formatElapsed(verdict.elapsedMs)} · {verdict.promptTokens}↑ /{" "}
                {verdict.completionTokens}↓ tok
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Synthesizer agent"
              disabled={anyBusy || agents.length === 0}
              value={effectiveSynthesizerId ?? ""}
              onChange={(e) => {
                const parsed = Number(e.currentTarget.value);
                if (Number.isInteger(parsed) && parsed > 0) {
                  councilStore.setSynthesizerAgentId(parsed);
                }
              }}
              className="rounded border border-border bg-background px-2 py-1 text-[11px] text-foreground outline-none focus:border-primary"
            >
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  Synthesize with {agent.name}
                </option>
              ))}
            </select>

            {verdict.status === "streaming" ? (
              <button
                type="button"
                onClick={() => void stopVerdict()}
                className="inline-flex items-center gap-1 rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1 text-[11px] font-medium text-destructive hover:bg-destructive/20"
              >
                <Square size={11} aria-hidden="true" />
                Stop Verdict
              </button>
            ) : (
              <button
                type="button"
                disabled={anyBusy || completedSeatCount === 0 || effectiveSynthesizerId === null}
                onClick={() => void synthesizeVerdict()}
                className="inline-flex items-center gap-1.5 rounded-[var(--desk-radius)] border border-primary bg-primary/15 px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-primary/25 disabled:opacity-40"
              >
                <Sparkles size={11} aria-hidden="true" />
                Synthesize Verdict
              </button>
            )}

            <button
              type="button"
              disabled={
                promoting !== null ||
                (verdict.content.trim().length === 0 && completedSeatCount === 0)
              }
              onClick={() => void promoteToLyceumNote()}
              className="inline-flex items-center gap-1 rounded-[var(--desk-radius)] border border-border bg-background px-2.5 py-1 text-[11px] font-medium hover:bg-accent disabled:opacity-40"
            >
              <FileText size={11} aria-hidden="true" />
              {promoting === "note" ? "Saving…" : "Promote to Lyceum Note"}
            </button>

            <button
              type="button"
              disabled={
                promoting !== null ||
                (verdict.content.trim().length === 0 && completedSeatCount === 0)
              }
              onClick={() => void promoteToBoardCard()}
              className="inline-flex items-center gap-1 rounded-[var(--desk-radius)] border border-border bg-background px-2.5 py-1 text-[11px] font-medium hover:bg-accent disabled:opacity-40"
            >
              <KanbanSquare size={11} aria-hidden="true" />
              {promoting === "card" ? "Creating…" : "Create Board Card"}
            </button>
          </div>
        </div>

        {verdict.error ? (
          <p
            role="alert"
            className="rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive"
          >
            {verdict.error}
          </p>
        ) : verdict.content.length > 0 ? (
          <div className="rounded border border-border/70 bg-background/60 p-3">
            <ChatMessageBody content={verdict.content} />
          </div>
        ) : (
          <p className="text-[11px] text-muted-foreground">
            Run a Council Critique above, then click Synthesize Verdict to merge the seats into a
            decision you can promote to Lyceum or Boards.
          </p>
        )}
      </section>
    </div>
  );
}
