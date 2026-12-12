import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BookOpen, Cpu, Search, Sparkles, X } from "lucide-react";
import { useDesk } from "@/desk";
import { FactionCorners, hasFactionSkin } from "@/faction/FactionSeam";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { useLook } from "@/look";
import {
  NIGHTLY_IN_PROGRESS,
  normalizeVersionTag,
  RELEASE_HIGHLIGHTS,
} from "@/settings/releaseHighlights";
import {
  FIELD_MANUAL_ENTRIES,
  FIELD_MANUAL_SECTIONS,
  MAX_MANUAL_QUERY_LENGTH,
  filterManualEntries,
  getWhatsNewEntries,
  isEntryNewInVersion,
  resolveActiveManualVersion,
  sanitizeManualQuery,
  type FieldManualEntry,
  type FieldManualSectionId,
} from "./fieldManualData";

export type FieldManualModalProps = {
  open: boolean;
  activeSection: FieldManualSectionId;
  onSelectSection: (section: FieldManualSectionId) => void;
  currentVersion?: string | null;
  onClose: () => void;
};

const SECTION_LABEL_BY_ID: ReadonlyMap<FieldManualSectionId, string> = new Map(
  FIELD_MANUAL_SECTIONS.map((s) => [s.id, s.label]),
);

function ManualEntryCard({
  entry,
  activeVersion,
  showSectionPill,
}: {
  entry: FieldManualEntry;
  activeVersion: string;
  showSectionPill: boolean;
}) {
  const isNew = isEntryNewInVersion(entry, activeVersion);
  const sectionLabel = SECTION_LABEL_BY_ID.get(entry.section) ?? entry.section;

  return (
    <article className="space-y-2.5 rounded-[var(--desk-radius)] border border-border bg-background/70 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="text-sm font-semibold text-foreground">{entry.title}</h3>
            {showSectionPill ? (
              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                {sectionLabel}
              </span>
            ) : null}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">{entry.summary}</p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {isNew ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
              <Sparkles size={10} aria-hidden="true" />
              NEW · v{activeVersion}
            </span>
          ) : (
            <span className="rounded-full border border-border/70 bg-muted/50 px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
              v{normalizeVersionTag(entry.sinceVersion)}
            </span>
          )}
          {entry.shortcut ? (
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">
              {entry.shortcut}
            </kbd>
          ) : null}
          {entry.mcpCapable ? (
            <span
              title="Also controllable by Hermes via Desk MCP"
              className="inline-flex items-center gap-1 rounded-full border border-primary/35 bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary"
            >
              <Cpu size={10} aria-hidden="true" />
              MCP
            </span>
          ) : null}
        </div>
      </div>

      {entry.steps.length > 0 ? (
        <ol className="list-decimal space-y-1 pl-4 text-xs leading-relaxed text-foreground/90">
          {entry.steps.map((step, index) => (
            <li key={`${entry.id}-step-${index}`}>{step}</li>
          ))}
        </ol>
      ) : null}

      {entry.technicalNote ? (
        <details className="rounded border border-border/60 bg-card/60 px-2.5 py-1.5 text-[11px] text-muted-foreground">
          <summary className="cursor-pointer select-none font-medium text-foreground/80 hover:text-foreground">
            Technical details
          </summary>
          <p className="mt-1.5 leading-relaxed">{entry.technicalNote}</p>
        </details>
      ) : null}
    </article>
  );
}

export function FieldManualModal({
  open,
  activeSection,
  onSelectSection,
  currentVersion,
  onClose,
}: FieldManualModalProps) {
  const desk = useDesk();
  const { paint } = useLook();
  const hasSkin = hasFactionSkin(paint);
  const titleId = useId();
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const tabRefs = useRef<Map<FieldManualSectionId, HTMLButtonElement | null>>(new Map());
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const contentScrollRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState("");
  const [isNightly, setIsNightly] = useState(false);
  const [previewNightly, setPreviewNightly] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void desk
      .updateStatus()
      .then((status) => {
        if (cancelled) return;
        setIsNightly(Boolean(status && (status.channel === "nightly" || status.is_prerelease)));
      })
      .catch(() => {
        if (!cancelled) {
          setIsNightly(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [desk, open]);

  const activeVersion = useMemo(
    () => resolveActiveManualVersion(currentVersion),
    [currentVersion],
  );

  const handleClose = useCallback(() => {
    setQuery("");
    onClose();
  }, [onClose]);

  useDismissLayer("field-manual-modal", DISMISS_PRIORITY.blockingModal, open, handleClose, {
    occludesWebview: true,
  });

  useEffect(() => {
    if (open) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const frame = window.requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(frame);
    }
    const prior = previousFocusRef.current;
    if (prior) {
      previousFocusRef.current = null;
      if (prior.isConnected) {
        prior.focus();
      }
    }
    return undefined;
  }, [open]);

  const trimmedQuery = sanitizeManualQuery(query);
  const isSearching = trimmedQuery.length > 0;

  const whatsNewEntries = useMemo(
    () => getWhatsNewEntries(FIELD_MANUAL_ENTRIES, activeVersion),
    [activeVersion],
  );

  const searchResults = useMemo(
    () => (isSearching ? filterManualEntries(FIELD_MANUAL_ENTRIES, trimmedQuery) : []),
    [isSearching, trimmedQuery],
  );

  const activeSectionMeta = useMemo(
    () => FIELD_MANUAL_SECTIONS.find((s) => s.id === activeSection) ?? FIELD_MANUAL_SECTIONS[0],
    [activeSection],
  );

  const sectionEntries = useMemo(() => {
    if (activeSection === "whats-new") {
      return whatsNewEntries;
    }
    if (activeSection === "release-history") {
      return [];
    }
    return FIELD_MANUAL_ENTRIES.filter((entry) => entry.section === activeSection);
  }, [activeSection, whatsNewEntries]);

  function selectTab(nextId: FieldManualSectionId, focusButton: boolean) {
    onSelectSection(nextId);
    if (contentScrollRef.current) {
      contentScrollRef.current.scrollTop = 0;
    }
    if (focusButton) {
      tabRefs.current.get(nextId)?.focus();
    }
  }

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const count = FIELD_MANUAL_SECTIONS.length;
    if (count === 0) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowDown") {
      nextIndex = (index + 1) % count;
    } else if (event.key === "ArrowUp") {
      nextIndex = (index - 1 + count) % count;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = count - 1;
    }
    if (nextIndex !== null) {
      event.preventDefault();
      const nextSection = FIELD_MANUAL_SECTIONS[nextIndex];
      if (nextSection) {
        selectTab(nextSection.id, true);
      }
    }
  }

  function clearSearch() {
    setQuery("");
    searchInputRef.current?.focus();
  }

  if (!open || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          handleClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`relative flex h-[85vh] max-h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-[var(--desk-radius)] border border-border bg-card text-foreground shadow-2xl ${
          hasSkin ? "faction-framed" : ""
        }`}
      >
        <FactionCorners paint={paint} />
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex items-center gap-2.5">
            <BookOpen
              size={17}
              className={hasSkin ? "shrink-0 text-[var(--desk-ornament)]" : "shrink-0 text-primary"}
              aria-hidden="true"
            />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id={titleId}
                  className={`text-sm font-semibold tracking-tight text-foreground ${
                    hasSkin ? "faction-masthead" : ""
                  }`}
                >
                  Desk Field Manual
                </h2>
                <span className="rounded-full border border-border bg-muted px-2 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                  v{activeVersion}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Plain-language guide to every room, shortcut, and feature in Valdorian Desk.
              </p>
            </div>
          </div>

          <div className="flex flex-1 items-center justify-end gap-2 sm:max-w-sm">
            <div className="relative flex-1">
              <Search
                size={13}
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <input
                ref={searchInputRef}
                type="search"
                maxLength={MAX_MANUAL_QUERY_LENGTH}
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
                aria-label="Search Field Manual"
                placeholder="Search rooms, features, shortcuts..."
                className="w-full rounded-md border border-border bg-background py-1.5 pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
              />
              {query.length > 0 ? (
                <button
                  type="button"
                  onClick={clearSearch}
                  aria-label="Clear search"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <X size={12} aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <button
              type="button"
              onClick={handleClose}
              aria-label="Close Field Manual"
              className="rounded p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Body: Sidebar Tabs + Scrollable Content */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <nav
            aria-label="Field Manual sections"
            className="w-48 shrink-0 overflow-y-auto border-r border-border bg-muted/20 p-2 sm:w-56"
          >
            <div
              role="tablist"
              aria-orientation="vertical"
              aria-label="Field Manual chapters"
              className="flex flex-col gap-0.5"
            >
              {FIELD_MANUAL_SECTIONS.map((section, index) => {
                const isSelected = !isSearching && activeSection === section.id;
                const isWhatsNew = section.id === "whats-new";
                return (
                  <button
                    key={section.id}
                    ref={(el) => {
                      tabRefs.current.set(section.id, el);
                    }}
                    type="button"
                    role="tab"
                    id={`manual-tab-${section.id}`}
                    aria-selected={isSelected}
                    aria-controls="field-manual-panel"
                    tabIndex={isSelected || (isSearching && index === 0) ? 0 : -1}
                    onClick={() => {
                      if (isSearching) {
                        setQuery("");
                      }
                      selectTab(section.id, false);
                    }}
                    onKeyDown={(event) => handleTabKeyDown(event, index)}
                    className={`flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      isSelected
                        ? hasSkin
                          ? "border border-[var(--desk-cloth-border)] bg-[var(--desk-cloth)] font-semibold text-[var(--desk-cloth-ink)]"
                          : "bg-accent font-semibold text-accent-foreground"
                        : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                    }`}
                  >
                    <span className="truncate">{section.label}</span>
                    {isWhatsNew && whatsNewEntries.length > 0 ? (
                      <span className="shrink-0 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.2 font-mono text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
                        {whatsNewEntries.length}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </nav>

          <div
            id="field-manual-panel"
            ref={contentScrollRef}
            role="tabpanel"
            aria-labelledby={isSearching ? undefined : `manual-tab-${activeSection}`}
            className="min-h-0 flex-1 overflow-y-auto p-5"
          >
            {isSearching ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2.5">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">
                      Search results ({searchResults.length})
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Showing matches across all Desk Field Manual chapters.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={clearSearch}
                    className="rounded border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent"
                  >
                    Clear search
                  </button>
                </div>

                {searchResults.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-3 rounded-[var(--desk-radius)] border border-dashed border-border bg-muted/20 px-6 py-10 text-center">
                    <p className="text-sm font-medium text-foreground">
                      No guide entries match &apos;{trimmedQuery}&apos;
                    </p>
                    <p className="max-w-md text-xs text-muted-foreground">
                      Try a room name like Focus, Boards, Calendar, Lyceum, Library, or a shortcut
                      like Ctrl+K.
                    </p>
                    <button
                      type="button"
                      onClick={clearSearch}
                      className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90"
                    >
                      Clear search
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {searchResults.map((entry) => (
                      <ManualEntryCard
                        key={entry.id}
                        entry={entry}
                        activeVersion={activeVersion}
                        showSectionPill={true}
                      />
                    ))}
                  </div>
                )}
              </div>
            ) : activeSection === "release-history" ? (
              <div className="space-y-4">
                <div className="border-b border-border/70 pb-3">
                  <h3 className="text-base font-semibold text-foreground">Release History</h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Every Valdorian Desk release summarized in plain everyday language, with
                    optional technical notes tucked underneath.
                  </p>
                </div>

                <div className="space-y-3">
                  {RELEASE_HIGHLIGHTS.map((release) => {
                    const isCurrent =
                      normalizeVersionTag(release.version) === activeVersion;
                    return (
                      <article
                        key={release.version}
                        className="space-y-2.5 rounded-[var(--desk-radius)] border border-border bg-background/70 p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-sm font-semibold text-foreground">
                            {release.headline}
                          </h4>
                          {isCurrent ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
                              <Sparkles size={10} aria-hidden="true" />
                              CURRENT · v{release.version}
                            </span>
                          ) : (
                            <span className="rounded-full border border-border/70 bg-muted/50 px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                              v{release.version}
                            </span>
                          )}
                        </div>
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          {release.summary}
                        </p>
                        <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-foreground/90">
                          {release.highlights.map((item, idx) => (
                            <li key={`${release.version}-hl-${idx}`}>{item}</li>
                          ))}
                        </ul>
                        {release.technicalNote ? (
                          <details className="rounded border border-border/60 bg-card/60 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                            <summary className="cursor-pointer select-none font-medium text-foreground/80 hover:text-foreground">
                              Technical details
                            </summary>
                            <p className="mt-1.5 leading-relaxed">{release.technicalNote}</p>
                          </details>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="border-b border-border/70 pb-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-foreground">
                        {activeSectionMeta?.label ?? "Field Manual"}
                      </h3>
                      {activeSection === "whats-new" ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
                          <Sparkles size={10} aria-hidden="true" />
                          NEW · v{activeVersion}
                        </span>
                      ) : null}
                    </div>
                    {activeSection === "whats-new" &&
                    NIGHTLY_IN_PROGRESS !== null &&
                    !isNightly ? (
                      <button
                        type="button"
                        onClick={() => setPreviewNightly((prev) => !prev)}
                        className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-500/20 dark:text-amber-300"
                      >
                        {previewNightly ? "Hide Nightly changes" : "Preview Nightly changes"}
                      </button>
                    ) : null}
                  </div>
                  {activeSectionMeta ? (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {activeSectionMeta.description}
                    </p>
                  ) : null}
                </div>

                {activeSection === "whats-new" &&
                NIGHTLY_IN_PROGRESS !== null &&
                (isNightly || previewNightly) ? (
                  <article className="space-y-2.5 rounded-[var(--desk-radius)] border border-amber-500/40 bg-amber-500/5 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/45 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                          <Sparkles size={10} aria-hidden="true" />
                          Nightly Channel (In Progress)
                        </span>
                        <span className="rounded-full border border-border/70 bg-muted/50 px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                          v{NIGHTLY_IN_PROGRESS.targetVersion}
                        </span>
                      </div>
                    </div>
                    <h4 className="text-sm font-semibold text-foreground">
                      {NIGHTLY_IN_PROGRESS.headline}
                    </h4>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {NIGHTLY_IN_PROGRESS.summary}
                    </p>
                    <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-foreground/90">
                      {NIGHTLY_IN_PROGRESS.items.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                    {NIGHTLY_IN_PROGRESS.technicalNote ? (
                      <details className="rounded border border-border/60 bg-card/60 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                        <summary className="cursor-pointer select-none font-medium text-foreground/80 hover:text-foreground">
                          Technical details
                        </summary>
                        <p className="mt-1.5 leading-relaxed">
                          {NIGHTLY_IN_PROGRESS.technicalNote}
                        </p>
                      </details>
                    ) : null}
                  </article>
                ) : null}

                {sectionEntries.length === 0 ? (
                  <div className="rounded-[var(--desk-radius)] border border-dashed border-border bg-muted/20 p-6 text-center text-xs text-muted-foreground">
                    No entries tagged for v{activeVersion} yet. Browse{" "}
                    <button
                      type="button"
                      onClick={() => selectTab("release-history", false)}
                      className="font-medium text-primary underline underline-offset-2"
                    >
                      Release History
                    </button>{" "}
                    to review all updates.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {sectionEntries.map((entry) => (
                      <ManualEntryCard
                        key={entry.id}
                        entry={entry}
                        activeVersion={activeVersion}
                        showSectionPill={activeSection === "whats-new"}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
