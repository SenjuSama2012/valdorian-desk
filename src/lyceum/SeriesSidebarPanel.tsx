import { ArrowDown, ArrowUp, BookCopy, FileStack } from "lucide-react";
import type { SeriesGroup, SeriesMember } from "./seriesModel";

export function SeriesSidebarPanel({
  groups,
  activeKey,
  onOpenMember,
  onReorderMember,
  onCompileDraft,
  onCompileToPackage,
}: {
  groups: readonly SeriesGroup[];
  activeKey: string | null;
  onOpenMember: (member: SeriesMember) => void;
  onReorderMember: (group: SeriesGroup, index: number, delta: -1 | 1) => void;
  onCompileDraft: (group: SeriesGroup) => void;
  onCompileToPackage: (group: SeriesGroup) => void;
}) {
  if (groups.length === 0) {
    return (
      <div className="space-y-2 rounded border border-dashed border-border p-3 text-[11px] text-muted-foreground">
        <div className="flex items-center gap-1.5 font-semibold text-foreground">
          <FileStack size={13} className="text-primary" aria-hidden="true" />
          No series yet
        </div>
        <p>
          Add <code>series: my-book</code> and <code>series_order: 1</code> in YAML frontmatter (or tag{" "}
          <code>#series/my-book</code>) to group chapters here.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {groups.map((group) => {
        const pct =
          group.totalGoalWords > 0
            ? Math.min(100, Math.round((group.totalWords / group.totalGoalWords) * 100))
            : null;
        return (
          <section
            key={group.slug}
            className="space-y-1.5 rounded-[var(--desk-radius)] border border-border bg-background/60 p-2"
          >
            <header className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="truncate text-xs font-semibold text-foreground">{group.slug}</h3>
                <div className="text-[10px] tabular-nums text-muted-foreground">
                  {group.totalWords.toLocaleString()} words
                  {pct !== null ? ` · ${pct}% of ${group.totalGoalWords.toLocaleString()}` : ""}
                </div>
              </div>
              <span className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">
                {group.members.length} pt
              </span>
            </header>

            <ul className="space-y-1">
              {group.members.map((member, idx) => (
                <li
                  key={member.docKey}
                  className={`flex items-center gap-1 rounded px-1.5 py-1 ${
                    activeKey === member.docKey
                      ? "bg-accent text-accent-foreground"
                      : "hover:bg-accent/50"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onOpenMember(member)}
                    className="min-w-0 flex-1 truncate text-left text-[11px]"
                  >
                    <span className="mr-1 font-mono text-[10px] text-muted-foreground">
                      {idx + 1}.
                    </span>
                    {member.title}
                  </button>
                  <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                    {member.words}w
                  </span>
                  {!member.readOnly ? (
                    <div className="flex shrink-0 items-center">
                      <button
                        type="button"
                        disabled={idx === 0}
                        aria-label={`Move ${member.title} up`}
                        onClick={() => onReorderMember(group, idx, -1)}
                        className="rounded p-0.5 text-muted-foreground hover:bg-accent disabled:opacity-30"
                      >
                        <ArrowUp size={10} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === group.members.length - 1}
                        aria-label={`Move ${member.title} down`}
                        onClick={() => onReorderMember(group, idx, 1)}
                        className="rounded p-0.5 text-muted-foreground hover:bg-accent disabled:opacity-30"
                      >
                        <ArrowDown size={10} aria-hidden="true" />
                      </button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap gap-1 pt-1">
              <button
                type="button"
                onClick={() => onCompileDraft(group)}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-border bg-card px-2 py-1 text-[10px] font-medium hover:bg-accent"
              >
                <BookCopy size={10} aria-hidden="true" />
                Compile Draft
              </button>
              <button
                type="button"
                onClick={() => onCompileToPackage(group)}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-primary px-2 py-1 text-[10px] font-medium text-primary-foreground hover:opacity-90"
              >
                Package All
              </button>
            </div>
          </section>
        );
      })}
    </div>
  );
}
