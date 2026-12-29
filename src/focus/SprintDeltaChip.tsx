import { Timer, X } from "lucide-react";
import {
  formatCountdown,
  useFocusTimerClock,
  useFocusTimerControls,
} from "@/focus/focusTimer";

export function WritingSprintChip({
  docKind,
  docRef,
  title,
  currentWords,
}: {
  docKind: "draft" | "vault";
  docRef: string;
  title: string;
  currentWords: number;
}) {
  const controls = useFocusTimerControls();
  const isThisSprint =
    controls.activeTaskRef?.kind === "writing_sprint" &&
    controls.activeTaskRef.docKind === docKind &&
    controls.activeTaskRef.docRef === docRef &&
    (controls.running || controls.paused);

  if (isThisSprint && controls.activeTaskRef?.kind === "writing_sprint") {
    const startWords = controls.activeTaskRef.startWords;
    return (
      <SprintCountdownLeaf
        deltaLabel={`+${Math.max(0, currentWords - startWords)} words`}
        paused={controls.paused}
        onStop={controls.clearSprint}
      />
    );
  }

  return (
    <button
      type="button"
      onClick={() =>
        controls.startSprint(
          {
            kind: "writing_sprint",
            docKind,
            docRef,
            title: title.trim() || "Untitled note",
            startWords: Math.max(0, currentWords),
          },
          25,
        )
      }
      title="Start a 25-minute Writing Sprint logged to Focus Sitting"
      className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-background/80 px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Timer size={11} aria-hidden="true" />
      <span className="hidden sm:inline">25m Sprint</span>
    </button>
  );
}

export function ReadingSprintChip({
  bookId,
  title,
  currentPage,
}: {
  bookId: number;
  title: string;
  currentPage: number | null;
}) {
  const controls = useFocusTimerControls();
  const isThisSprint =
    controls.activeTaskRef?.kind === "reading_sprint" &&
    controls.activeTaskRef.bookId === bookId &&
    (controls.running || controls.paused);

  if (isThisSprint && controls.activeTaskRef?.kind === "reading_sprint") {
    const startPage = controls.activeTaskRef.startPage;
    const deltaLabel =
      startPage !== null && currentPage !== null
        ? `+${Math.max(0, Math.round(currentPage - startPage))} pp`
        : "Sprint active";
    return (
      <SprintCountdownLeaf
        deltaLabel={deltaLabel}
        paused={controls.paused}
        onStop={controls.clearSprint}
      />
    );
  }

  return (
    <button
      type="button"
      onClick={() =>
        controls.startSprint(
          {
            kind: "reading_sprint",
            bookId,
            title: title.trim() || "Untitled book",
            startPage: currentPage !== null && Number.isFinite(currentPage) ? Math.floor(currentPage) : null,
          },
          25,
        )
      }
      title="Start a 25-minute Reading Sprint logged to Focus Sitting"
      className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-background/80 px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Timer size={11} aria-hidden="true" />
      <span className="hidden sm:inline">25m Sprint</span>
    </button>
  );
}

/**
 * Tick-isolated leaf component: subscribes solely to `useFocusTimerClock()`
 * so parent editors and reading carrels incur 0 re-renders per 1 Hz tick.
 */
function SprintCountdownLeaf({
  deltaLabel,
  paused,
  onStop,
}: {
  deltaLabel: string;
  paused: boolean;
  onStop: () => void;
}) {
  const remainingSec = useFocusTimerClock();
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded border border-primary/40 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-foreground">
      <Timer size={11} className="text-primary" aria-hidden="true" />
      <span className="font-mono">{formatCountdown(remainingSec)}</span>
      <span className="text-muted-foreground">{paused ? "(paused)" : deltaLabel}</span>
      <button
        type="button"
        onClick={onStop}
        aria-label="Stop sprint"
        title="Stop sprint"
        className="rounded p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
      >
        <X size={10} aria-hidden="true" />
      </button>
    </span>
  );
}
