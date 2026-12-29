import { useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  BookMarked,
  Clock,
  Compass,
  GraduationCap,
  GripVertical,
  History,
  Link2,
  ListTree,
} from "lucide-react";
import type { BoardRecord, VaultSearchHit } from "@/desk";
import { FactionCorners } from "@/faction/FactionSeam";
import type { PaintId } from "@/look";
import { FeynmanTeachBack } from "./FeynmanTeachBack";
import { FirstPrinciplesRail } from "./FirstPrinciplesRail";
import { SourcesBasketTab } from "./SourcesBasketTab";
import {
  findNextNonDescendantHeadingIndex,
  type BacklinkHit,
  type DocRef,
  type DocSnapshot,
  type HeadingItem,
} from "./lyceumModel";
import type { DocBuffer } from "./lyceumWorkspace";

export type RightTab = "outline" | "backlinks" | "history" | "lenses" | "teachback" | "sources";

export type LyceumInspectorRailProps = {
  paint: PaintId;
  isCompact: boolean;
  rightTab: RightTab;
  activeBuffer: DocBuffer | null;
  boards: ReadonlyArray<BoardRecord>;
  activeHeadings: readonly HeadingItem[];
  activeBacklinks: { linked: readonly BacklinkHit[]; unlinked: readonly BacklinkHit[] };
  vaultBacklinkHits: readonly VaultSearchHit[];
  activeSnapshots: readonly DocSnapshot[];
  teachBackVeiled: boolean;
  onToggleTeachBackVeil: (veiled: boolean) => void;
  onChangeRightTab: (tab: RightTab) => void;
  onScrollToLine: (line: number) => void;
  onReorderHeading?: (fromIndex: number, toIndex: number) => void;
  onOpenDocument: (ref: DocRef) => void;
  onLinkUnlinkedMention: (hit: BacklinkHit) => void;
  onSaveManualCheckpoint: () => void;
  onPreviewSnapshot: (snap: DocSnapshot) => void;
  onCreateTemplateNote: (templateId: "axiom-canvas" | "decision-journal") => void;
  onAppendToActiveNote: (markdown: string) => void;
  onInsertCitationQuote?: (quoteMarkdown: string) => void;
  onInsertCitationFootnote?: (key: string, referenceLine: string) => void;
  sourcesRefreshNonce?: number;
};

export function LyceumInspectorRail({
  paint,
  isCompact,
  rightTab,
  activeBuffer,
  boards,
  activeHeadings,
  activeBacklinks,
  vaultBacklinkHits,
  activeSnapshots,
  teachBackVeiled,
  onToggleTeachBackVeil,
  onChangeRightTab,
  onScrollToLine,
  onReorderHeading,
  onOpenDocument,
  onLinkUnlinkedMention,
  onSaveManualCheckpoint,
  onPreviewSnapshot,
  onCreateTemplateNote,
  onAppendToActiveNote,
  onInsertCitationQuote,
  onInsertCitationFootnote,
  sourcesRefreshNonce = 0,
}: LyceumInspectorRailProps) {
  const [draggingHeadingIdx, setDraggingHeadingIdx] = useState<number | null>(null);
  const [dragOverHeadingIdx, setDragOverHeadingIdx] = useState<number | null>(null);
  const didDragHeadingRef = useRef(false);
  const canReorderHeadings = Boolean(
    activeBuffer && !activeBuffer.readOnly && onReorderHeading && activeHeadings.length > 1,
  );
  return (
    <aside
      className={`flex w-72 max-w-[88vw] shrink-0 flex-col border-l border-border bg-card ${
        isCompact ? "absolute inset-y-0 right-0 z-20 shadow-xl" : "relative bg-card/75"
      }`}
      aria-label="Document inspector"
    >
      <FactionCorners paint={paint} />
      <div className="grid grid-cols-6 gap-0.5 border-b border-border p-1 text-xs" role="tablist">
        {(
          [
            { id: "outline", label: "Outline", icon: ListTree },
            { id: "backlinks", label: "Links", icon: Link2 },
            { id: "sources", label: "Sources", icon: BookMarked },
            { id: "history", label: "History", icon: History },
            { id: "lenses", label: "Lenses", icon: Compass },
            { id: "teachback", label: "Teach", icon: GraduationCap },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            title={tab.label}
            aria-label={tab.label}
            aria-selected={rightTab === tab.id}
            onClick={() => onChangeRightTab(tab.id)}
            className={`inline-flex flex-col items-center justify-center gap-0.5 rounded px-0.5 py-1 text-[9px] font-medium ${
              rightTab === tab.id
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:bg-accent/40"
            }`}
          >
            <tab.icon size={11} aria-hidden="true" />
            <span className="truncate">{tab.label}</span>
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2.5 text-xs">
        {rightTab === "lenses" ? (
          <FirstPrinciplesRail
            activeBuffer={activeBuffer}
            boards={boards}
            onCreateTemplateNote={onCreateTemplateNote}
            onAppendToActiveNote={onAppendToActiveNote}
          />
        ) : rightTab === "teachback" ? (
          <FeynmanTeachBack
            activeBuffer={activeBuffer}
            veiled={teachBackVeiled}
            onToggleVeil={onToggleTeachBackVeil}
          />
        ) : !activeBuffer ? (
          <p className="text-muted-foreground">Open a note to inspect it.</p>
        ) : rightTab === "sources" ? (
          <SourcesBasketTab
            docKind={activeBuffer.ref.kind}
            docRef={
              activeBuffer.ref.kind === "draft"
                ? String(activeBuffer.ref.draftId)
                : `${activeBuffer.ref.vaultId}:${activeBuffer.ref.relPath}`
            }
            readOnly={activeBuffer.readOnly}
            refreshNonce={sourcesRefreshNonce}
            onInsertQuote={(md) => onInsertCitationQuote?.(md)}
            onInsertFootnote={(key, refLine) => onInsertCitationFootnote?.(key, refLine)}
          />
        ) : rightTab === "outline" ? (
          activeHeadings.length === 0 ? (
            <p className="text-muted-foreground">No headings yet (#, ##, ###).</p>
          ) : (
            <ul className="space-y-1">
              {activeHeadings.map((h, index) => {
                const isDragOver =
                  dragOverHeadingIdx === index && draggingHeadingIdx !== index;
                const nextDownIndex = findNextNonDescendantHeadingIndex(activeHeadings, index);
                return (
                  <li
                    key={`${h.line}-${h.slug}-${index}`}
                    draggable={canReorderHeadings}
                    onDragStart={(event) => {
                      if (!canReorderHeadings) return;
                      didDragHeadingRef.current = true;
                      setDraggingHeadingIdx(index);
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", String(index));
                    }}
                    onDragOver={(event) => {
                      if (!canReorderHeadings) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                      if (dragOverHeadingIdx !== index) {
                        setDragOverHeadingIdx(index);
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverHeadingIdx === index) {
                        setDragOverHeadingIdx(null);
                      }
                    }}
                    onDrop={(event) => {
                      if (!canReorderHeadings || !onReorderHeading) return;
                      event.preventDefault();
                      const raw = event.dataTransfer.getData("text/plain");
                      const parsed = Number.parseInt(raw, 10);
                      const fromIndex =
                        draggingHeadingIdx !== null
                          ? draggingHeadingIdx
                          : Number.isInteger(parsed)
                            ? parsed
                            : -1;
                      if (fromIndex >= 0 && fromIndex !== index) {
                        onReorderHeading(fromIndex, index);
                      }
                      setDraggingHeadingIdx(null);
                      setDragOverHeadingIdx(null);
                      window.setTimeout(() => {
                        didDragHeadingRef.current = false;
                      }, 0);
                    }}
                    onDragEnd={() => {
                      setDraggingHeadingIdx(null);
                      setDragOverHeadingIdx(null);
                      window.setTimeout(() => {
                        didDragHeadingRef.current = false;
                      }, 0);
                    }}
                    className={`group flex items-center gap-0.5 rounded transition-colors ${
                      isDragOver ? "ring-1 ring-primary bg-primary/10" : ""
                    } ${draggingHeadingIdx === index ? "opacity-50" : ""}`}
                  >
                    {canReorderHeadings ? (
                      <GripVertical
                        size={11}
                        aria-hidden="true"
                        className="ml-0.5 shrink-0 cursor-grab text-muted-foreground/60 group-hover:text-muted-foreground active:cursor-grabbing"
                      />
                    ) : null}
                    <button
                      type="button"
                      style={{ paddingLeft: `${(h.level - 1) * 10 + 4}px` }}
                      onClick={() => {
                        if (didDragHeadingRef.current) {
                          didDragHeadingRef.current = false;
                          return;
                        }
                        onScrollToLine(h.line);
                      }}
                      className="min-w-0 flex-1 truncate rounded py-1 pr-1 text-left text-xs hover:bg-accent/50"
                    >
                      {h.text}
                    </button>
                    {canReorderHeadings && onReorderHeading ? (
                      <div className="flex shrink-0 items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                        <button
                          type="button"
                          disabled={index === 0}
                          aria-label={`Move "${h.text}" up`}
                          title="Move section up"
                          onClick={() => onReorderHeading(index, index - 1)}
                          className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
                        >
                          <ArrowUp size={11} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={nextDownIndex < 0}
                          aria-label={`Move "${h.text}" down`}
                          title="Move section down"
                          onClick={() => {
                            if (nextDownIndex >= 0) {
                              onReorderHeading(index, nextDownIndex);
                            }
                          }}
                          className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
                        >
                          <ArrowDown size={11} aria-hidden="true" />
                        </button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )
        ) : rightTab === "backlinks" ? (
          <div className="space-y-3">
            <div>
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Linked Mentions ({activeBacklinks.linked.length})
              </div>
              {activeBacklinks.linked.length === 0 ? (
                <p className="text-muted-foreground">No incoming [[wiki-links]].</p>
              ) : (
                <ul className="space-y-1">
                  {activeBacklinks.linked.map((hit) => (
                    <li key={hit.docKey}>
                      <button
                        type="button"
                        onClick={() => onOpenDocument(hit.ref)}
                        className="w-full rounded border border-border/60 bg-background/60 p-1.5 text-left hover:bg-accent/50"
                      >
                        <div className="truncate font-medium">{hit.title}</div>
                        <div className="line-clamp-2 text-[11px] text-muted-foreground">
                          {hit.snippet}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Unlinked Mentions ({activeBacklinks.unlinked.length})
              </div>
              {activeBacklinks.unlinked.length === 0 ? (
                <p className="text-muted-foreground">No unlinked mentions.</p>
              ) : (
                <ul className="space-y-1">
                  {activeBacklinks.unlinked.map((hit) => (
                    <li
                      key={hit.docKey}
                      className="rounded border border-border/60 bg-background/60 p-1.5"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenDocument(hit.ref)}
                          className="truncate font-medium hover:underline"
                        >
                          {hit.title}
                        </button>
                        {!hit.readOnly ? (
                          <button
                            type="button"
                            onClick={() => onLinkUnlinkedMention(hit)}
                            className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[10px] hover:bg-accent"
                          >
                            Link
                          </button>
                        ) : null}
                      </div>
                      <div className="line-clamp-2 text-[11px] text-muted-foreground">
                        {hit.snippet}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {vaultBacklinkHits.length > 0 && activeBuffer.ref.kind === "vault" ? (
              <div>
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Vault Mentions ({vaultBacklinkHits.length})
                </div>
                <ul className="space-y-1">
                  {vaultBacklinkHits.map((hit) => (
                    <li key={`${hit.rel_path}:${hit.line}`}>
                      <button
                        type="button"
                        onClick={() => {
                          if (activeBuffer.ref.kind === "vault") {
                            onOpenDocument({
                              kind: "vault",
                              vaultId: activeBuffer.ref.vaultId,
                              relPath: hit.rel_path,
                            });
                          }
                        }}
                        className="w-full rounded border border-border/60 bg-background/60 p-1.5 text-left hover:bg-accent/50"
                      >
                        <div className="truncate font-medium">{hit.title}</div>
                        <div className="line-clamp-2 text-[11px] text-muted-foreground">
                          {hit.snippet}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-2">
            <button
              type="button"
              onClick={onSaveManualCheckpoint}
              className="w-full rounded border border-border bg-background px-2 py-1 text-xs font-medium hover:bg-accent"
            >
              + Save Checkpoint Now
            </button>
            {activeSnapshots.length === 0 ? (
              <p className="text-muted-foreground">
                No checkpoints yet. Checkpoints are saved automatically before agent edits.
              </p>
            ) : (
              <ul className="space-y-1">
                {activeSnapshots.map((snap) => (
                  <li key={snap.id}>
                    <button
                      type="button"
                      onClick={() => onPreviewSnapshot(snap)}
                      className="w-full rounded border border-border/60 bg-background/60 p-2 text-left hover:bg-accent/50"
                    >
                      <div className="font-medium">{snap.label}</div>
                      <div className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                        <Clock size={10} aria-hidden="true" />
                        {new Date(snap.createdAt).toLocaleString()}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
