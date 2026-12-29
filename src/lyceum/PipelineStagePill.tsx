import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";
import { CalendarDays, Kanban, Link2, Plus, Unlink } from "lucide-react";
import {
  errorMessage,
  useDesk,
  type BoardCard,
  type BoardColumn,
  type BoardRecord,
  type LinkedBoardCardSummary,
} from "@/desk";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";

export type PipelineStagePillProps = {
  docKind: "draft" | "vault";
  docRef: string;
  docTitle: string;
  docExcerpt: string;
  boards: readonly BoardRecord[];
  onNotify?: (message: string, tone: "success" | "error" | "info") => void;
};

export function PipelineStagePill({
  docKind,
  docRef,
  docTitle,
  docExcerpt,
  boards,
  onNotify,
}: PipelineStagePillProps) {
  const desk = useDesk();
  const navigate = useNavigate();
  const [links, setLinks] = useState<LinkedBoardCardSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [popoverMode, setPopoverMode] = useState<"list" | "link" | "spawn">("list");

  const [selectedBoardId, setSelectedBoardId] = useState<number>(boards[0]?.id ?? 0);
  const [columns, setColumns] = useState<BoardColumn[]>([]);
  const [selectedColumnId, setSelectedColumnId] = useState<number>(0);
  const [boardCards, setBoardCards] = useState<BoardCard[]>([]);
  const [selectedCardId, setSelectedCardId] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const refreshLinks = useCallback(async () => {
    if (!docRef) {
      setLinks([]);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const next = await desk.listCardsForLinkedDoc(docKind, docRef);
      setLinks(next);
    } catch (err: unknown) {
      setLoadError(sanitizeDiagnosticsText(errorMessage(err)));
    } finally {
      setLoading(false);
    }
  }, [desk, docKind, docRef]);

  useEffect(() => {
    void refreshLinks();
  }, [refreshLinks]);

  useEffect(() => {
    const unsubStore = desk.subscribe("store-changed", () => {
      void refreshLinks();
    });
    const unsubSync = desk.subscribe("sync-updated", () => {
      void refreshLinks();
    });
    return () => {
      unsubStore();
      unsubSync();
    };
  }, [desk, refreshLinks]);

  useEffect(() => {
    if (!popoverOpen) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (
        target instanceof Node &&
        (containerRef.current?.contains(target) || popoverRef.current?.contains(target))
      ) {
        return;
      }
      setPopoverOpen(false);
    }
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [popoverOpen]);

  useDismissLayer(
    `pipeline-stage-${docKind}-${docRef}`,
    DISMISS_PRIORITY.contextMenu,
    popoverOpen,
    () => setPopoverOpen(false),
    { occludesWebview: true },
  );

  useEffect(() => {
    if (!popoverOpen || (popoverMode !== "link" && popoverMode !== "spawn")) return;
    const effectiveBoardId = selectedBoardId || boards[0]?.id || 0;
    if (!effectiveBoardId) return;
    if (effectiveBoardId !== selectedBoardId) {
      setSelectedBoardId(effectiveBoardId);
    }
    let cancelled = false;
    void Promise.all([
      desk.listColumns(effectiveBoardId),
      popoverMode === "link" ? desk.listBoardCards(effectiveBoardId) : Promise.resolve([]),
    ])
      .then(([cols, cards]) => {
        if (cancelled) return;
        setColumns(cols);
        setSelectedColumnId((prev) => (cols.some((c) => c.id === prev) ? prev : (cols[0]?.id ?? 0)));
        const openCards = cards.filter((c) => !c.archived_at);
        setBoardCards(openCards);
        setSelectedCardId((prev) =>
          openCards.some((c) => c.id === prev) ? prev : (openCards[0]?.id ?? 0),
        );
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          onNotify?.(sanitizeDiagnosticsText(errorMessage(err)), "error");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [desk, popoverOpen, popoverMode, selectedBoardId, boards, onNotify]);

  function openAtTrigger(mode: "list" | "link" | "spawn") {
    const rect = containerRef.current?.getBoundingClientRect();
    if (rect) {
      setPopoverPos({
        top: Math.min(rect.bottom + 6, Math.max(8, window.innerHeight - 300)),
        left: Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - 310)),
      });
    }
    setPopoverMode(mode);
    if (boards[0] && !selectedBoardId) {
      setSelectedBoardId(boards[0].id);
    }
    setPopoverOpen(true);
  }

  async function handleBindExisting() {
    if (!selectedCardId) return;
    setSubmitting(true);
    try {
      await desk.setBoardCardLinkedDoc(selectedCardId, docKind, docRef);
      await refreshLinks();
      setPopoverMode("list");
      onNotify?.("Linked document to board card.", "success");
    } catch (err: unknown) {
      onNotify?.(sanitizeDiagnosticsText(errorMessage(err)), "error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSpawnCard() {
    if (!selectedBoardId || !selectedColumnId) return;
    setSubmitting(true);
    try {
      const card = await desk.spawnCardForDoc(
        docKind,
        docRef,
        selectedBoardId,
        selectedColumnId,
        docTitle.trim() || "Untitled",
        docExcerpt.slice(0, 500),
      );
      await refreshLinks();
      setPopoverMode("list");
      onNotify?.(`Spawned "${card.title}" in ${card.board_name}.`, "success");
    } catch (err: unknown) {
      onNotify?.(sanitizeDiagnosticsText(errorMessage(err)), "error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUnlink(cardId: number) {
    setSubmitting(true);
    try {
      await desk.setBoardCardLinkedDoc(cardId, null, null);
      await refreshLinks();
      onNotify?.("Unlinked card from document.", "info");
    } catch (err: unknown) {
      onNotify?.(sanitizeDiagnosticsText(errorMessage(err)), "error");
    } finally {
      setSubmitting(false);
    }
  }

  const primary = links[0] ?? null;

  return (
    <div ref={containerRef} className="relative inline-flex shrink-0 items-center">
      {primary ? (
        <button
          type="button"
          onClick={() => (popoverOpen ? setPopoverOpen(false) : openAtTrigger("list"))}
          className="inline-flex max-w-[260px] items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-foreground hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          title="View linked board cards"
        >
          <Kanban size={11} className="shrink-0 text-primary" aria-hidden="true" />
          <span className="truncate">
            {primary.board_name} · {primary.column_name}
          </span>
          {primary.card_date ? (
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-background/80 px-1 py-0 text-[10px] text-muted-foreground">
              <CalendarDays size={9} aria-hidden="true" />
              {primary.card_date}
            </span>
          ) : null}
          {links.length > 1 ? (
            <span className="shrink-0 rounded-full bg-primary/20 px-1.5 text-[10px] font-semibold">
              +{links.length - 1}
            </span>
          ) : null}
        </button>
      ) : (
        <button
          type="button"
          disabled={boards.length === 0}
          onClick={() => (popoverOpen ? setPopoverOpen(false) : openAtTrigger("spawn"))}
          title={
            boards.length === 0
              ? "Create a board first to link this document"
              : "Link this note to a board card"
          }
          className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-background/80 px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Link2 size={11} aria-hidden="true" />
          <span className="hidden sm:inline">Link to Board</span>
        </button>
      )}

      {popoverOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={popoverRef}
              role="dialog"
              aria-label="Content Pipeline Links"
              style={{ top: popoverPos.top, left: popoverPos.left }}
              className="fixed z-[45] w-[300px] max-w-[92vw] rounded-[var(--desk-radius)] border border-border bg-popover p-2.5 text-xs text-popover-foreground shadow-lg"
            >
              <div className="mb-2 flex items-center justify-between gap-1 border-b border-border pb-1.5">
                <span className="font-semibold">Content Pipeline</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setPopoverMode("list")}
                    className={`rounded px-1.5 py-0.5 text-[10px] ${
                      popoverMode === "list"
                        ? "bg-accent font-medium text-accent-foreground"
                        : "text-muted-foreground hover:bg-accent/40"
                    }`}
                  >
                    Linked ({links.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPopoverMode("link")}
                    className={`rounded px-1.5 py-0.5 text-[10px] ${
                      popoverMode === "link"
                        ? "bg-accent font-medium text-accent-foreground"
                        : "text-muted-foreground hover:bg-accent/40"
                    }`}
                  >
                    Bind
                  </button>
                  <button
                    type="button"
                    onClick={() => setPopoverMode("spawn")}
                    className={`rounded px-1.5 py-0.5 text-[10px] ${
                      popoverMode === "spawn"
                        ? "bg-accent font-medium text-accent-foreground"
                        : "text-muted-foreground hover:bg-accent/40"
                    }`}
                  >
                    New
                  </button>
                </div>
              </div>

              {loadError ? (
                <p className="mb-2 rounded bg-destructive/10 px-2 py-1 text-[11px] text-destructive">
                  {loadError}
                </p>
              ) : null}

              {popoverMode === "list" ? (
                loading && links.length === 0 ? (
                  <p className="py-2 text-[11px] text-muted-foreground">Loading linked cards…</p>
                ) : links.length === 0 ? (
                  <p className="py-2 text-[11px] text-muted-foreground">
                    Not linked to any board card yet.
                  </p>
                ) : (
                  <ul className="max-h-48 space-y-1.5 overflow-y-auto">
                    {links.map((link) => (
                      <li
                        key={link.card_id}
                        className="flex items-start justify-between gap-1.5 rounded border border-border/70 bg-background/70 p-1.5"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setPopoverOpen(false);
                            navigate(`/boards?board=${link.board_id}&card=${link.card_id}`);
                          }}
                          className="min-w-0 flex-1 text-left hover:underline"
                        >
                          <div className="truncate font-medium">{link.title}</div>
                          <div className="truncate text-[10px] text-muted-foreground">
                            {link.board_name} · {link.column_name}
                            {link.card_date ? ` · ${link.card_date}` : ""}
                          </div>
                        </button>
                        <button
                          type="button"
                          disabled={submitting}
                          title="Unlink card"
                          aria-label={`Unlink ${link.title}`}
                          onClick={() => void handleUnlink(link.card_id)}
                          className="shrink-0 rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-40"
                        >
                          <Unlink size={11} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )
              ) : popoverMode === "link" ? (
                <div className="space-y-2">
                  <label className="block space-y-1">
                    <span className="text-[10px] font-medium text-muted-foreground">Board</span>
                    <select
                      value={selectedBoardId}
                      onChange={(e) => setSelectedBoardId(Number(e.target.value))}
                      className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
                    >
                      {boards.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] font-medium text-muted-foreground">Card</span>
                    <select
                      value={selectedCardId}
                      onChange={(e) => setSelectedCardId(Number(e.target.value))}
                      className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
                    >
                      {boardCards.length === 0 ? (
                        <option value={0}>No active cards</option>
                      ) : (
                        boardCards.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.title}
                          </option>
                        ))
                      )}
                    </select>
                  </label>
                  <button
                    type="button"
                    disabled={submitting || !selectedCardId}
                    onClick={() => void handleBindExisting()}
                    className="inline-flex w-full items-center justify-center gap-1 rounded bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
                  >
                    <Link2 size={11} aria-hidden="true" />
                    Bind to Card
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <label className="block space-y-1">
                    <span className="text-[10px] font-medium text-muted-foreground">Board</span>
                    <select
                      value={selectedBoardId}
                      onChange={(e) => setSelectedBoardId(Number(e.target.value))}
                      className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
                    >
                      {boards.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] font-medium text-muted-foreground">Column</span>
                    <select
                      value={selectedColumnId}
                      onChange={(e) => setSelectedColumnId(Number(e.target.value))}
                      className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
                    >
                      {columns.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    disabled={submitting || !selectedBoardId || !selectedColumnId}
                    onClick={() => void handleSpawnCard()}
                    className="inline-flex w-full items-center justify-center gap-1 rounded bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
                  >
                    <Plus size={11} aria-hidden="true" />
                    Spawn Linked Card
                  </button>
                </div>
              )}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
