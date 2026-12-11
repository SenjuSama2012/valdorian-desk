import { Clock, History, Link2, ListTree } from "lucide-react";
import type { VaultSearchHit } from "@/desk";
import { FactionCorners } from "@/faction/FactionSeam";
import type { PaintId } from "@/look";
import type {
  BacklinkHit,
  DocRef,
  DocSnapshot,
  HeadingItem,
} from "./lyceumModel";
import type { DocBuffer } from "./lyceumWorkspace";

export type RightTab = "outline" | "backlinks" | "history";

export type LyceumInspectorRailProps = {
  paint: PaintId;
  isCompact: boolean;
  rightTab: RightTab;
  activeBuffer: DocBuffer | null;
  activeHeadings: readonly HeadingItem[];
  activeBacklinks: { linked: readonly BacklinkHit[]; unlinked: readonly BacklinkHit[] };
  vaultBacklinkHits: readonly VaultSearchHit[];
  activeSnapshots: readonly DocSnapshot[];
  onChangeRightTab: (tab: RightTab) => void;
  onScrollToLine: (line: number) => void;
  onOpenDocument: (ref: DocRef) => void;
  onLinkUnlinkedMention: (hit: BacklinkHit) => void;
  onSaveManualCheckpoint: () => void;
  onPreviewSnapshot: (snap: DocSnapshot) => void;
};

export function LyceumInspectorRail({
  paint,
  isCompact,
  rightTab,
  activeBuffer,
  activeHeadings,
  activeBacklinks,
  vaultBacklinkHits,
  activeSnapshots,
  onChangeRightTab,
  onScrollToLine,
  onOpenDocument,
  onLinkUnlinkedMention,
  onSaveManualCheckpoint,
  onPreviewSnapshot,
}: LyceumInspectorRailProps) {
  return (
    <aside
      className={`flex w-64 max-w-[85vw] shrink-0 flex-col border-l border-border bg-card ${
        isCompact ? "absolute inset-y-0 right-0 z-20 shadow-xl" : "relative bg-card/75"
      }`}
      aria-label="Document inspector"
    >
      <FactionCorners paint={paint} />
      <div className="grid grid-cols-3 gap-1 border-b border-border p-2 text-xs" role="tablist">
        {(
          [
            { id: "outline", label: "Outline", icon: ListTree },
            { id: "backlinks", label: "Links", icon: Link2 },
            { id: "history", label: "History", icon: History },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={rightTab === tab.id}
            onClick={() => onChangeRightTab(tab.id)}
            className={`inline-flex items-center justify-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium ${
              rightTab === tab.id
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:bg-accent/40"
            }`}
          >
            <tab.icon size={11} aria-hidden="true" />
            {tab.label}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2.5 text-xs">
        {!activeBuffer ? (
          <p className="text-muted-foreground">Open a note to inspect it.</p>
        ) : rightTab === "outline" ? (
          activeHeadings.length === 0 ? (
            <p className="text-muted-foreground">No headings yet (#, ##, ###).</p>
          ) : (
            <ul className="space-y-1">
              {activeHeadings.map((h) => (
                <li key={`${h.line}-${h.slug}`}>
                  <button
                    type="button"
                    style={{ paddingLeft: `${(h.level - 1) * 10 + 4}px` }}
                    onClick={() => onScrollToLine(h.line)}
                    className="w-full truncate rounded py-1 pr-1 text-left text-xs hover:bg-accent/50"
                  >
                    {h.text}
                  </button>
                </li>
              ))}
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
