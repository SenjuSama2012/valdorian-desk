import { useEffect, useId, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Gauge, X } from "lucide-react";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { analyzeReadability } from "./readability";

export function ReadabilityChip({ body }: { body: string }) {
  const [debouncedBody, setDebouncedBody] = useState(body);
  const [open, setOpen] = useState(false);
  const layerId = useId();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedBody(body);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [body]);

  useDismissLayer(`readability-popover-${layerId}`, DISMISS_PRIORITY.boardOverlay, open, () => setOpen(false), {
    occludesWebview: true,
  });

  const report = useMemo(() => analyzeReadability(debouncedBody), [debouncedBody]);
  if (report.words === 0) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Readability, pacing & hook diagnostics"
        className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Gauge size={11} className="text-primary" aria-hidden="true" />
        <span className="tabular-nums">G{report.fleschKincaidGrade}</span>
        <span className="text-muted-foreground">·</span>
        <span>Hook {report.hookLabel}</span>
      </button>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
              onClick={(e) => {
                if (e.target === e.currentTarget) setOpen(false);
              }}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Readability diagnostics"
                className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-[var(--desk-radius)] border border-border bg-card p-4 text-xs shadow-xl"
              >
                <div className="mb-3 flex items-center justify-between border-b border-border pb-2">
                  <div className="flex items-center gap-1.5 font-semibold text-foreground">
                    <Gauge size={14} className="text-primary" aria-hidden="true" />
                    Readability & Hook Diagnostics
                  </div>
                  <button
                    type="button"
                    aria-label="Close readability diagnostics"
                    onClick={() => setOpen(false)}
                    className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>

                <div className="mb-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded border border-border bg-background p-2">
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Grade</div>
                    <div className="text-base font-semibold tabular-nums">{report.fleschKincaidGrade}</div>
                  </div>
                  <div className="rounded border border-border bg-background p-2">
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Avg Sent</div>
                    <div className="text-base font-semibold tabular-nums">{report.avgWordsPerSentence}w</div>
                  </div>
                  <div className="rounded border border-border bg-background p-2">
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Hook</div>
                    <div className="text-base font-semibold tabular-nums">
                      {report.hookLabel} ({report.hookScore})
                    </div>
                  </div>
                </div>

                <div className="mb-3 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                  <span>Sentences: {report.sentences}</span>
                  <span>·</span>
                  <span>Variance: {report.sentenceVariance}w</span>
                  <span>·</span>
                  <span>Passive: {report.passiveCount}</span>
                  <span>·</span>
                  <span>Hedges: {report.hedgeCount}</span>
                </div>

                {report.hints.length === 0 ? (
                  <p className="rounded border border-border bg-background px-3 py-2 text-[11px] text-muted-foreground">
                    Clean pacing and crisp claims. No immediate warnings.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {report.hints.map((h) => (
                      <li
                        key={h.kind}
                        className="rounded border border-border bg-background px-3 py-2"
                      >
                        <div className="font-medium text-foreground">{h.label}</div>
                        <div className="text-[11px] text-muted-foreground">{h.detail}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
