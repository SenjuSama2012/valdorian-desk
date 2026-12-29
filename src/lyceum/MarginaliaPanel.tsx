import { useEffect, useState } from "react";
import { CheckCircle2, CornerDownLeft, Edit3, RotateCcw, Trash2 } from "lucide-react";
import { errorMessage, useDesk, type LyceumMarginalia } from "@/desk";
import { findMarginaliaAnchorRange } from "./marginaliaAnchor";

export function MarginaliaPanel({
  docKind,
  docRef,
  docBody,
  refreshNonce = 0,
  onJumpToRange,
  onNotify,
}: {
  docKind: "draft" | "vault";
  docRef: string;
  docBody: string;
  refreshNonce?: number;
  onJumpToRange?: (from: number, to: number) => void;
  onNotify?: (message: string, tone: "success" | "error" | "info") => void;
}) {
  const desk = useDesk();
  const [items, setItems] = useState<LyceumMarginalia[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editBody, setEditBody] = useState("");
  const [showResolved, setShowResolved] = useState(false);
  const [armedDeleteId, setArmedDeleteId] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    desk
      .listLyceumMarginalia(docKind, docRef)
      .then((rows) => {
        if (!cancelled) setItems(rows);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [desk, docKind, docRef, refreshNonce]);

  async function toggleResolved(item: LyceumMarginalia) {
    try {
      const updated = await desk.updateLyceumMarginalia({
        id: item.id,
        resolved: !item.resolved,
      });
      setItems((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    } catch (err) {
      onNotify?.(errorMessage(err), "error");
    }
  }

  async function saveEdit(item: LyceumMarginalia) {
    const clean = editBody.trim();
    if (!clean) return;
    try {
      const updated = await desk.updateLyceumMarginalia({ id: item.id, body: clean });
      setItems((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      setEditingId(null);
      setEditBody("");
    } catch (err) {
      onNotify?.(errorMessage(err), "error");
    }
  }

  async function remove(item: LyceumMarginalia) {
    try {
      await desk.deleteLyceumMarginalia(item.id);
      setItems((prev) => prev.filter((m) => m.id !== item.id));
      onNotify?.("Margin note deleted.", "info");
    } catch (err) {
      onNotify?.(errorMessage(err), "error");
    }
  }

  const visible = items.filter((m) => showResolved || !m.resolved);
  const resolvedCount = items.filter((m) => m.resolved).length;

  if (loading) {
    return <p className="text-xs text-muted-foreground">Loading margin notes…</p>;
  }
  if (error) {
    return <p className="text-xs text-destructive">{error}</p>;
  }

  return (
    <div className="space-y-2 text-xs">
      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
        <span>{items.length - resolvedCount} open</span>
        {resolvedCount > 0 ? (
          <button
            type="button"
            onClick={() => setShowResolved((v) => !v)}
            className="hover:text-foreground hover:underline"
          >
            {showResolved ? "Hide resolved" : `Show resolved (${resolvedCount})`}
          </button>
        ) : null}
      </div>

      {visible.length === 0 ? (
        <p className="rounded border border-dashed border-border p-2.5 text-[11px] text-muted-foreground">
          Select prose in the editor and click <strong>Comment</strong> to attach a non-destructive margin note.
        </p>
      ) : (
        <ul className="space-y-2">
          {visible.map((item) => {
            const range = findMarginaliaAnchorRange(docBody, item);
            const isEditing = editingId === item.id;
            return (
              <li
                key={item.id}
                className={`space-y-1.5 rounded-[var(--desk-radius)] border p-2 ${
                  item.resolved
                    ? "border-border/50 bg-muted/30 opacity-75"
                    : "border-border bg-background/70"
                }`}
              >
                <div className="flex items-start justify-between gap-1">
                  <button
                    type="button"
                    disabled={!range}
                    onClick={() => {
                      if (range) onJumpToRange?.(range.from, range.to);
                    }}
                    className="min-w-0 flex-1 border-l-2 border-primary/50 pl-1.5 text-left text-[10px] italic text-muted-foreground line-clamp-2 enabled:hover:text-foreground"
                  >
                    “{item.quote_text}”
                  </button>
                  {!range ? (
                    <span className="shrink-0 rounded border border-amber-500/40 bg-amber-500/10 px-1 text-[9px] font-medium text-foreground">
                      Unanchored
                    </span>
                  ) : null}
                </div>

                {isEditing ? (
                  <div className="space-y-1">
                    <textarea
                      rows={3}
                      value={editBody}
                      onChange={(e) => setEditBody(e.currentTarget.value)}
                      className="w-full rounded border border-primary bg-background px-1.5 py-1 text-[11px] outline-none"
                    />
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded border border-border px-1.5 py-0.5 text-[10px]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => void saveEdit(item)}
                        className="rounded bg-primary px-1.5 py-0.5 text-[10px] font-medium text-primary-foreground"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="whitespace-pre-wrap text-[11px] text-foreground">{item.body}</p>
                )}

                <div className="flex items-center justify-end gap-1 text-[10px] text-muted-foreground">
                  {range && onJumpToRange ? (
                    <button
                      type="button"
                      title="Jump to quote"
                      onClick={() => onJumpToRange(range.from, range.to)}
                      className="rounded p-1 hover:bg-accent hover:text-foreground"
                    >
                      <CornerDownLeft size={11} aria-hidden="true" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    title={item.resolved ? "Reopen" : "Resolve"}
                    onClick={() => void toggleResolved(item)}
                    className="rounded p-1 hover:bg-accent hover:text-foreground"
                  >
                    {item.resolved ? (
                      <RotateCcw size={11} aria-hidden="true" />
                    ) : (
                      <CheckCircle2 size={11} aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    title="Edit comment"
                    onClick={() => {
                      setEditingId(item.id);
                      setEditBody(item.body);
                    }}
                    className="rounded p-1 hover:bg-accent hover:text-foreground"
                  >
                    <Edit3 size={11} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    title={armedDeleteId === item.id ? "Click again to confirm delete" : "Delete comment"}
                    onClick={() => {
                      if (armedDeleteId === item.id) {
                        setArmedDeleteId(null);
                        void remove(item);
                      } else {
                        setArmedDeleteId(item.id);
                      }
                    }}
                    className={`rounded p-1 ${
                      armedDeleteId === item.id
                        ? "bg-destructive/15 px-1.5 font-medium text-destructive"
                        : "hover:bg-destructive/10 hover:text-destructive"
                    }`}
                  >
                    {armedDeleteId === item.id ? "Confirm" : <Trash2 size={11} aria-hidden="true" />}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
