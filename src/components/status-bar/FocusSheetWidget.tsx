import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Check, CheckSquare, Plus, Square } from "lucide-react";
import { useNavigate } from "react-router";
import { useDeskToast } from "@/components/ui/toast";
import { useStoreRefresh } from "@/conclave/deskScope";
import { desk, errorMessage, type FocusLineRecord } from "@/desk";
import { emitFocusChanged, FOCUS_CHANGED_EVENT } from "@/focus/focusModel";
import { useLook, wornName } from "@/look";
import type { SharedWidgetProps } from "./HermesWidget";
import { WidgetPopover } from "./WidgetPopover";

export function FocusSheetWidget({
  open,
  order,
  barEl,
  triggerEl,
  setTriggerRef,
  dropEdge,
  onToggle,
  onClose,
  onMove,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: SharedWidgetProps) {
  const navigate = useNavigate();
  const { paint } = useLook();
  const { pushToast } = useDeskToast();

  const [openFocusLines, setOpenFocusLines] = useState<FocusLineRecord[]>([]);
  const [miniDraft, setMiniDraft] = useState("");
  const [addingMiniLine, setAddingMiniLine] = useState(false);
  const [busyMiniIds, setBusyMiniIds] = useState<ReadonlySet<number>>(() => new Set());

  const loadFocusOpen = useCallback(async () => {
    try {
      const all = await desk.listFocusLines();
      setOpenFocusLines(all.filter((line) => !line.done));
    } catch {
      // Ignore silent status-bar poll errors
    }
  }, []);

  useEffect(() => {
    void loadFocusOpen();
    const onFocusChanged = () => {
      void loadFocusOpen();
    };
    window.addEventListener(FOCUS_CHANGED_EVENT, onFocusChanged);
    return () => window.removeEventListener(FOCUS_CHANGED_EVENT, onFocusChanged);
  }, [loadFocusOpen]);

  useStoreRefresh(() => {
    void loadFocusOpen();
  }, ["focus"]);

  useEffect(() => {
    if (open) {
      void loadFocusOpen();
    }
  }, [open, loadFocusOpen]);

  async function addMiniFocusLine(event: FormEvent) {
    event.preventDefault();
    const text = miniDraft.trim();
    if (!text || addingMiniLine) {
      return;
    }
    setAddingMiniLine(true);
    try {
      const created = await desk.addFocusLine(text);
      setOpenFocusLines((prev) => [created, ...prev]);
      setMiniDraft("");
      emitFocusChanged();
    } catch (err: unknown) {
      pushToast(`Could not add line: ${errorMessage(err)}`, "error");
    } finally {
      setAddingMiniLine(false);
    }
  }

  async function completeMiniFocusLine(line: FocusLineRecord) {
    if (busyMiniIds.has(line.id)) {
      return;
    }
    setBusyMiniIds((prev) => {
      const next = new Set(prev);
      next.add(line.id);
      return next;
    });
    try {
      await desk.setFocusLineDone(line.id, true);
      setOpenFocusLines((prev) => prev.filter((item) => item.id !== line.id));
      emitFocusChanged();
    } catch (err: unknown) {
      pushToast(`Could not complete line: ${errorMessage(err)}`, "error");
    } finally {
      setBusyMiniIds((prev) => {
        const next = new Set(prev);
        next.delete(line.id);
        return next;
      });
    }
  }

  const focusLabel = wornName("Focus", "focus", paint);

  return (
    <>
      <button
        ref={setTriggerRef}
        type="button"
        draggable
        data-drop-edge={dropEdge ?? undefined}
        className="desk-status-widget"
        aria-expanded={open}
        onClick={onToggle}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onDragEnd={onDragEnd}
      >
        <CheckSquare size={12} aria-hidden="true" />
        <span>
          {focusLabel} · {openFocusLines.length}
        </span>
      </button>

      <WidgetPopover
        open={open}
        title={`${focusLabel} Sheet`}
        widgetId="focus-sheet"
        order={order}
        barEl={barEl}
        triggerEl={triggerEl}
        onMove={onMove}
        onClose={onClose}
      >
        <div className="space-y-2.5">
          <form onSubmit={(event) => void addMiniFocusLine(event)} className="flex gap-1.5">
            <input
              value={miniDraft}
              onChange={(event) => setMiniDraft(event.target.value)}
              placeholder="Quick add focus line…"
              aria-label="Quick add focus line"
              className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary"
            />
            <button
              type="submit"
              aria-label="Add focus line"
              title="Add focus line"
              disabled={miniDraft.trim().length === 0 || addingMiniLine}
              className="inline-flex items-center gap-1 rounded bg-primary px-2 py-1 text-primary-foreground disabled:opacity-40"
            >
              <Plus size={12} aria-hidden="true" />
            </button>
          </form>

          {openFocusLines.length === 0 ? (
            <p className="text-muted-foreground">The Focus sheet is clear.</p>
          ) : (
            <ul className="max-h-48 space-y-1 overflow-y-auto">
              {openFocusLines.slice(0, 6).map((line) => {
                const busy = busyMiniIds.has(line.id);
                return (
                  <li key={line.id}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void completeMiniFocusLine(line)}
                      className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-accent disabled:opacity-40"
                    >
                      {busy ? (
                        <Check size={12} className="shrink-0 text-primary" aria-hidden="true" />
                      ) : (
                        <Square
                          size={12}
                          className="shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                      )}
                      <span className="truncate">{line.text}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <button
            type="button"
            className="text-primary underline-offset-2 hover:underline"
            onClick={() => {
              onClose();
              void navigate("/focus");
            }}
          >
            Open {focusLabel} →
          </button>
        </div>
      </WidgetPopover>
    </>
  );
}
