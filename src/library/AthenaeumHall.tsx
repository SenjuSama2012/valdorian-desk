import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  Globe,
  Hash,
  Headphones,
  ImagePlus,
  Loader2,
  Pencil,
  Pin,
  PinOff,
  Play,
  Plus,
  Search,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import { useNavigate } from "react-router";
import type { LibraryAgentRole } from "./libraryAgents";
import { DeskContextMenuWrapper, type DeskContextAction } from "@/components/ui/context-menu";
import { useDeskToast } from "@/components/ui/toast";
import { useOpenAgentDrawer } from "@/conclave/deskScope";
import { formatEntityLink } from "@/desk/entityLinks";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { Markdown } from "@/markdown";
import {
  useDesk,
  errorMessage,
  normalizeSafeHttpUrl,
  type AdlerLevel,
  type AgentSummary,
  type BookAdlerState,
  type BookGenre,
  type LibrarySearchResult,
  type PyramidTier,
  type ReaderBook,
  type ReaderHighlight,
  type ReaderNote,
} from "../desk";
import { buildSyntopicalRoundtablePrompt } from "./adlerCoach";
import { FactionCorners, FactionWatermark, hasFactionSkin } from "../faction/FactionSeam";
import { formatAudioTime, useAudiobookControls } from "../focus/audiobookPlayer";
import { useLook } from "../look";
import {
  createSafeCoverBlob,
  MAX_COVER_UPLOAD_BYTES,
  resizeImageSourceToCoverDataUrl,
  validateCoverImageBytes,
} from "./coverUtils";
import {
  ADLER_LEVEL_OPTIONS,
  BOOK_GENRE_OPTIONS,
  bookStatusLabel,
  buildSyntopicalTopicMap,
  compileSyntopicalTopicMarkdown,
  countFourQuestionsAnswered,
  getBookAdler,
  isValidHttpUrl,
  PYRAMID_TIER_OPTIONS,
  selectActiveDeskBooks,
} from "./libraryModel";

type ShelfFilter = "all" | "reading" | "queued" | "finished" | "reference";
type HallTab = "shelf" | "syntopical";

function pyramidTierBadgeLabel(tier: PyramidTier): string {
  if (tier === "skim") return "Skim";
  if (tier === "inexhaustible") return "Inexhaustible";
  return "One-Read";
}

type AthenaeumHallProps = {
  books: ReadonlyArray<ReaderBook>;
  adlerByBook: Record<string, BookAdlerState>;
  selectedBookId: number | null;
  selectedNotes: ReadonlyArray<ReaderNote>;
  selectedHighlights: ReadonlyArray<ReaderHighlight>;
  search: string;
  searchResult: LibrarySearchResult | null;
  onSearchChange: (q: string) => void;
  onSelectBook: (bookId: number) => void;
  onOpenCarrel: (bookId: number) => void;
  onOpenCalibre: () => void;
  onImportLocalBook: () => void;
  onAddAudiobook: (mode: "file" | "folder") => void;
  onAttachAudiobook: (bookId: number, mode: "file" | "folder") => void;
  onDetachAudiobook: (bookId: number) => void;
  onAddReferenceBook: (title: string, author: string, url: string) => Promise<void>;
  onUpdateBook: (
    book: ReaderBook,
    patch: { title: string; author: string; status: string; url: string },
  ) => Promise<void>;
  onDeleteBookRequest: (book: ReaderBook) => void;
  onTogglePin: (bookId: number) => void;
  onUpdateDescription: (bookId: number, description: string) => void;
  onUpdateAdler: (bookId: number, updater: (cur: BookAdlerState) => BookAdlerState) => void;
  onOpenExport: () => void;
  onAskAgent: (role: LibraryAgentRole, prompt: string) => void;
  studyCoachLabel: string;
  researchLabel: string;
};

export function AthenaeumHall({
  books,
  adlerByBook,
  selectedBookId,
  selectedNotes,
  selectedHighlights,
  search,
  searchResult,
  onSearchChange,
  onSelectBook,
  onOpenCarrel,
  onOpenCalibre,
  onImportLocalBook,
  onAddAudiobook,
  onAttachAudiobook,
  onDetachAudiobook,
  onAddReferenceBook,
  onUpdateBook,
  onDeleteBookRequest,
  onTogglePin,
  onUpdateDescription,
  onUpdateAdler,
  onOpenExport,
  onAskAgent,
  studyCoachLabel,
  researchLabel,
}: AthenaeumHallProps) {
  const desk = useDesk();
  const { paint } = useLook();
  const custodes = hasFactionSkin(paint);
  const navigate = useNavigate();
  const { pushToast } = useDeskToast();
  const openAgentDrawer = useOpenAgentDrawer();
  const audiobook = useAudiobookControls();

  function bookContextActions(book: ReaderBook): DeskContextAction[] {
    const deskLink = formatEntityLink({ kind: "book", id: book.id });
    return [
      {
        id: "copy-link",
        label: "Copy Desk Link",
        onSelect: () => {
          void navigator.clipboard?.writeText(deskLink);
          pushToast(`Copied ${deskLink}`, "info");
        },
      },
      {
        id: "pin-focus",
        label: "Pin to Focus",
        onSelect: () => {
          void desk
            .addFocusLine(
              `Read: ${book.title}${book.author ? ` (${book.author})` : ""} ${deskLink}`,
            )
            .then(
              () => pushToast(`Pinned "${book.title}" to Focus.`, "success"),
              (err: unknown) => pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error"),
            );
        },
      },
      {
        id: "send-hermes",
        label: "Send to Hermes",
        onSelect: () => {
          openAgentDrawer(
            `Help me with book ${deskLink} ("${book.title}"${book.author ? ` by ${book.author}` : ""}).`,
          );
        },
      },
    ];
  }

  const [hallTab, setHallTab] = useState<HallTab>("shelf");
  const [filter, setFilter] = useState<ShelfFilter>("all");
  const [addOpen, setAddOpen] = useState(false);
  const [addAudioOpen, setAddAudioOpen] = useState(false);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const [confirmRemoveCoverBookId, setConfirmRemoveCoverBookId] = useState<number | null>(null);
  const [confirmDetachAudioBookId, setConfirmDetachAudioBookId] = useState<number | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [newAuthor, setNewAuthor] = useState("");
  const [newUrl, setNewUrl] = useState("");

  // Edit book inline state
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editAuthor, setEditAuthor] = useState("");
  const [editStatus, setEditStatus] = useState("reading");
  const [editUrl, setEditUrl] = useState("");

  // Lazy-loaded Syntopical data across all shelf books
  const [syntopicalLoading, setSyntopicalLoading] = useState(false);
  const [allHighlights, setAllHighlights] = useState<Record<number, ReaderHighlight[]>>({});
  const [allNotes, setAllNotes] = useState<Record<number, ReaderNote[]>>({});
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);

  // Citation-Only Syntopical Roundtable state
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  const [roundtableAgentId, setRoundtableAgentId] = useState<number | null>(null);
  const [roundtableState, setRoundtableState] = useState<{
    topic: string;
    turnId: string;
    content: string;
    streaming: boolean;
    error: string | null;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void desk
      .listAgents()
      .then((list) => {
        if (cancelled) return;
        setAgents(list);
        setRoundtableAgentId((prev) =>
          prev !== null && list.some((a) => a.id === prev) ? prev : (list[0]?.id ?? null),
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [desk]);

  async function runCitationOnlyRoundtable() {
    if (!activeTopicGroup) return;
    const agent = agents.find((a) => a.id === roundtableAgentId) ?? agents[0];
    if (!agent) {
      pushToast("No Hermes agent configured for Syntopical Roundtable.", "error");
      return;
    }
    const built = buildSyntopicalRoundtablePrompt(activeTopicGroup);
    const turnId = `syntopical-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const sessionId = `syntopical-rt-${Date.now()}`;
    setRoundtableState({
      topic: activeTopicGroup.topic,
      turnId,
      content: "",
      streaming: true,
      error: null,
    });
    try {
      await desk.streamCouncilTurn(
        turnId,
        sessionId,
        agent.id,
        built.roleLens,
        built.prompt,
        (ev) => {
          if (ev.turn_id !== turnId) return;
          if (ev.kind === "delta" && ev.text) {
            setRoundtableState((prev) =>
              prev && prev.turnId === turnId
                ? { ...prev, content: `${prev.content}${ev.text}` }
                : prev,
            );
          } else if (ev.kind === "error") {
            setRoundtableState((prev) =>
              prev && prev.turnId === turnId
                ? { ...prev, streaming: false, error: sanitizeDiagnosticsText(ev.text || "Stream error") }
                : prev,
            );
          } else if (ev.kind === "done") {
            setRoundtableState((prev) =>
              prev && prev.turnId === turnId ? { ...prev, streaming: false } : prev,
            );
          }
        },
      );
      setRoundtableState((prev) =>
        prev && prev.turnId === turnId ? { ...prev, streaming: false } : prev,
      );
    } catch (err: unknown) {
      setRoundtableState((prev) =>
        prev && prev.turnId === turnId
          ? { ...prev, streaming: false, error: sanitizeDiagnosticsText(errorMessage(err)) }
          : prev,
      );
    }
  }

  const activeDeskBooks = useMemo(
    () => selectActiveDeskBooks(books, adlerByBook, 5),
    [books, adlerByBook],
  );

  const filteredBooks = useMemo(() => {
    const base = searchResult ? searchResult.books : books;
    if (filter === "all") return base;
    return base.filter((b) => b.status === filter);
  }, [books, searchResult, filter]);

  const selectedBook = books.find((b) => b.id === selectedBookId) ?? null;
  const selectedAdler = selectedBook ? getBookAdler(adlerByBook, selectedBook.id) : null;

  const topicGroups = useMemo(
    () => buildSyntopicalTopicMap(books, adlerByBook, allHighlights, allNotes),
    [books, adlerByBook, allHighlights, allNotes],
  );

  async function loadSyntopicalTab() {
    setHallTab("syntopical");
    setSyntopicalLoading(true);
    try {
      const pairs = await Promise.all(
        books.map(async (b) => {
          const [h, n] = await Promise.all([
            desk.listBookHighlights(b.id),
            desk.listBookNotes(b.id),
          ]);
          return { id: b.id, h, n };
        }),
      );
      const nextH: Record<number, ReaderHighlight[]> = {};
      const nextN: Record<number, ReaderNote[]> = {};
      for (const p of pairs) {
        nextH[p.id] = p.h;
        nextN[p.id] = p.n;
      }
      setAllHighlights(nextH);
      setAllNotes(nextN);
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    } finally {
      setSyntopicalLoading(false);
    }
  }

  function openExternalReference(url: string) {
    const canonical = normalizeSafeHttpUrl(url);
    if (!canonical) {
      pushToast("Only http:// and https:// reference URLs without embedded credentials can be opened.", "error");
      return;
    }
    void desk.openExternalUrl(canonical).then((opened) => {
      if (!opened) {
        pushToast("Could not open external reference URL.", "error");
      }
    });
  }

  const activeTopicGroup =
    topicGroups.find((g) => g.topic === selectedTopic) ?? topicGroups[0] ?? null;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Hall Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card/70 px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setHallTab("shelf")}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 font-medium ${
              hallTab === "shelf"
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-background hover:bg-accent"
            }`}
          >
            <BookOpen size={13} aria-hidden="true" />
            Bookshelf ({books.length})
          </button>
          <button
            type="button"
            onClick={() => void loadSyntopicalTab()}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 font-medium ${
              hallTab === "syntopical"
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-background hover:bg-accent"
            }`}
          >
            <Hash size={13} aria-hidden="true" />
            Syntopical Topics
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative">
            <Search
              size={12}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search books, notes, quotes..."
              aria-label="Search library"
              className="w-52 rounded border border-border bg-background py-1 pr-2 pl-7 text-xs outline-none focus:border-primary"
            />
          </div>
          <button
            type="button"
            onClick={onImportLocalBook}
            className="inline-flex items-center gap-1 rounded border border-border bg-background px-2.5 py-1 font-medium hover:bg-accent"
          >
            <FolderOpen size={13} aria-hidden="true" />
            Import Book
          </button>
          <button
            type="button"
            onClick={() => {
              setAddAudioOpen((v) => !v);
              setAddOpen(false);
            }}
            className="inline-flex items-center gap-1 rounded border border-border bg-background px-2.5 py-1 font-medium hover:bg-accent"
          >
            <Headphones size={13} aria-hidden="true" />
            Add Audiobook
          </button>
          <button
            type="button"
            onClick={() => {
              setAddOpen((v) => !v);
              setAddAudioOpen(false);
            }}
            className="inline-flex items-center gap-1 rounded border border-border bg-background px-2.5 py-1 font-medium hover:bg-accent"
          >
            <Plus size={13} aria-hidden="true" />
            Add Reference
          </button>
          <button
            type="button"
            onClick={onOpenCalibre}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-semibold ${
              custodes
                ? "border border-[var(--desk-cloth-border)] bg-[var(--desk-cloth)] text-[var(--desk-cloth-ink)]"
                : "bg-primary text-primary-foreground hover:opacity-90"
            }`}
          >
            <Globe size={13} aria-hidden="true" />
            Open Calibre-Web
          </button>
        </div>
      </div>

      {/* Add Audiobook Quick Picker */}
      {addAudioOpen ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-accent/25 px-4 py-2 text-xs">
          <span className="font-medium text-foreground">Add Audiobook:</span>
          <button
            type="button"
            onClick={() => {
              setAddAudioOpen(false);
              onAddAudiobook("file");
            }}
            className="inline-flex items-center gap-1 rounded border border-border bg-background px-2.5 py-1 hover:bg-accent"
          >
            <Headphones size={12} aria-hidden="true" />
            Single Audio File (.m4b, .mp3, …)
          </button>
          <button
            type="button"
            onClick={() => {
              setAddAudioOpen(false);
              onAddAudiobook("folder");
            }}
            className="inline-flex items-center gap-1 rounded border border-border bg-background px-2.5 py-1 hover:bg-accent"
          >
            <FolderOpen size={12} aria-hidden="true" />
            Chapter Folder
          </button>
          <button
            type="button"
            onClick={() => setAddAudioOpen(false)}
            className="ml-auto rounded border border-border px-2 py-1 hover:bg-accent"
          >
            Cancel
          </button>
        </div>
      ) : null}

      {/* Add Reference Inline Form */}
      {addOpen ? (
        <form
          className="flex flex-wrap items-center gap-2 border-b border-border bg-accent/25 px-4 py-2 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newTitle.trim()) return;
            if (newUrl.trim() && !isValidHttpUrl(newUrl)) {
              pushToast("Reference URL must start with http:// or https://.", "error");
              return;
            }
            void onAddReferenceBook(newTitle.trim(), newAuthor.trim(), newUrl.trim()).then(() => {
              setNewTitle("");
              setNewAuthor("");
              setNewUrl("");
              setAddOpen(false);
            });
          }}
        >
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Book or article title..."
            className="min-w-44 flex-1 rounded border border-border bg-background px-2 py-1"
          />
          <input
            value={newAuthor}
            onChange={(e) => setNewAuthor(e.target.value)}
            placeholder="Author..."
            className="w-40 rounded border border-border bg-background px-2 py-1"
          />
          <input
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            placeholder="Optional https:// reference URL..."
            className="w-56 rounded border border-border bg-background px-2 py-1"
          />
          <button
            type="submit"
            disabled={!newTitle.trim()}
            className="rounded bg-primary px-3 py-1 font-medium text-primary-foreground disabled:opacity-40"
          >
            Add
          </button>
        </form>
      ) : null}

      {hallTab === "syntopical" ? (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <aside className="w-60 shrink-0 overflow-y-auto border-r border-border bg-card/60 p-3 text-xs">
            <p className="mb-2 font-semibold text-foreground">Topics Across Shelf</p>
            {syntopicalLoading ? (
              <p className="text-muted-foreground">Scanning shelf passages…</p>
            ) : topicGroups.length === 0 ? (
              <p className="text-muted-foreground">
                Tag quotes or notes with <code>#topic</code> to compare authors side-by-side.
              </p>
            ) : (
              <div className="space-y-1">
                {topicGroups.map((group) => (
                  <button
                    key={group.topic}
                    type="button"
                    onClick={() => setSelectedTopic(group.topic)}
                    className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left ${
                      activeTopicGroup?.topic === group.topic
                        ? "bg-primary text-primary-foreground"
                        : "hover:bg-accent"
                    }`}
                  >
                    <span className="truncate font-medium">#{group.topic}</span>
                    <span className="text-[10px] opacity-80">
                      {group.bookCount}b · {group.entries.length}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </aside>
          <div className="min-h-0 flex-1 overflow-y-auto p-4 text-xs">
            {!activeTopicGroup ? (
              <div className="relative flex min-h-40 items-center justify-center overflow-hidden">
                <FactionWatermark paint={paint} roomId="library" />
                <p className="relative z-10 text-muted-foreground">
                  Select a topic to view author passages side-by-side.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-foreground">
                      Syntopical Study: #{activeTopicGroup.topic}
                    </h2>
                    <p className="text-muted-foreground">
                      {activeTopicGroup.bookCount} book(s) · {activeTopicGroup.entries.length} passage(s) — quote-backed, no forced verdict.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {agents.length > 0 ? (
                      <select
                        aria-label="Roundtable Hermes agent"
                        value={roundtableAgentId ?? ""}
                        onChange={(e) => {
                          const n = Number(e.target.value);
                          if (Number.isInteger(n) && n > 0) setRoundtableAgentId(n);
                        }}
                        className="rounded border border-border bg-background px-2 py-1.5 text-[11px]"
                      >
                        {agents.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    ) : null}
                    {roundtableState?.streaming ? (
                      <button
                        type="button"
                        onClick={() => {
                          void desk.cancelAgentTurn(roundtableState.turnId).catch(() => undefined);
                          setRoundtableState((prev) => (prev ? { ...prev, streaming: false } : null));
                        }}
                        className="inline-flex items-center gap-1.5 rounded border border-destructive/40 bg-destructive/10 px-3 py-1.5 font-medium text-destructive hover:bg-destructive/20"
                      >
                        <Square size={12} aria-hidden="true" />
                        Stop Roundtable
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={agents.length === 0 || activeTopicGroup.entries.length === 0}
                        onClick={() => void runCitationOnlyRoundtable()}
                        className="inline-flex items-center gap-1.5 rounded border border-primary/50 bg-primary/10 px-3 py-1.5 font-medium text-primary hover:bg-primary/20 disabled:opacity-40"
                      >
                        <Sparkles size={13} aria-hidden="true" />
                        Run Citation-Only Roundtable
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const md = compileSyntopicalTopicMarkdown(activeTopicGroup);
                        void desk
                          .saveDraftMeta(
                            null,
                            `Syntopical: #${activeTopicGroup.topic}`,
                            md,
                            "Syntopical",
                            [activeTopicGroup.topic, "syntopical"],
                          )
                          .then((created) => {
                            pushToast(`Exported #${activeTopicGroup.topic} to Lyceum.`, "success");
                            void navigate(`/lyceum?draft=${created.id}`);
                          })
                          .catch((err: unknown) =>
                            pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error"),
                          );
                      }}
                      className="inline-flex items-center gap-1.5 rounded bg-primary px-3 py-1.5 font-medium text-primary-foreground hover:opacity-90"
                    >
                      <FileText size={13} aria-hidden="true" />
                      Export Syntopical Draft to Lyceum
                    </button>
                  </div>
                </div>

                {roundtableState && roundtableState.topic === activeTopicGroup.topic ? (
                  <div className="space-y-2 rounded-md border border-primary/40 bg-card p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">
                        Citation-Only Roundtable — #{roundtableState.topic}
                      </span>
                      {!roundtableState.streaming && roundtableState.content ? (
                        <button
                          type="button"
                          onClick={() => {
                            const md = `# Syntopical Roundtable: #${roundtableState.topic}\n\n${roundtableState.content}\n\n---\n\n${compileSyntopicalTopicMarkdown(activeTopicGroup)}`;
                            void desk
                              .saveDraftMeta(
                                null,
                                `Roundtable: #${roundtableState.topic}`,
                                md,
                                "Syntopical",
                                [roundtableState.topic, "syntopical", "roundtable"],
                              )
                              .then((created) => {
                                pushToast("Saved Roundtable to Lyceum.", "success");
                                void navigate(`/lyceum?draft=${created.id}`);
                              })
                              .catch((err: unknown) => pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error"));
                          }}
                          className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-[11px] hover:bg-accent"
                        >
                          <FileText size={11} aria-hidden="true" />
                          Save to Lyceum
                        </button>
                      ) : null}
                    </div>
                    {roundtableState.streaming && !roundtableState.content ? (
                      <div className="flex items-center gap-1.5 text-muted-foreground">
                        <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                        <span>Synthesizing strictly from your {activeTopicGroup.entries.length} extracted passage(s)…</span>
                      </div>
                    ) : null}
                    {roundtableState.error ? (
                      <p className="text-destructive">{roundtableState.error}</p>
                    ) : null}
                    {roundtableState.content ? <Markdown source={roundtableState.content} /> : null}
                  </div>
                ) : null}

                <div className="grid gap-3 md:grid-cols-2">
                  {activeTopicGroup.entries.map((entry) => (
                    <div
                      key={`${entry.kind}-${entry.id}`}
                      className="space-y-1.5 rounded-md border border-border bg-card p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-foreground">{entry.bookTitle}</span>
                        <span className="text-[10px] text-muted-foreground">{entry.bookAuthor}</span>
                      </div>
                      <p className="whitespace-pre-wrap text-foreground">“{entry.text}”</p>
                      {entry.synthesis ? (
                        <p className="rounded bg-accent/30 px-2 py-1 text-[11px] text-muted-foreground">
                          {entry.synthesis}
                        </p>
                      ) : null}
                      <span className="block font-mono text-[10px] text-muted-foreground">
                        {entry.location}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Main Shelf + Book Dossier */
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
          {/* Left / Main: On-the-Desk Active Stack + Filterable Catalog */}
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            {/* On-the-Desk Active Stack */}
            {activeDeskBooks.length > 0 && !search.trim() ? (
              <section className="space-y-2" aria-label="On the Desk active books">
                <div className="flex items-center justify-between text-xs">
                  <h2 className="font-semibold uppercase tracking-wide text-muted-foreground">
                    On the Desk ({activeDeskBooks.length})
                  </h2>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                  {activeDeskBooks.map((book) => {
                    const adler = getBookAdler(adlerByBook, book.id);
                    const qCount = countFourQuestionsAnswered(adler.fourQuestions);
                    const fourQDots = [
                      { id: "q1", filled: adler.fourQuestions.q1Whole.trim().length > 0 },
                      { id: "q2", filled: adler.fourQuestions.q2Detail.trim().length > 0 },
                      { id: "q3", filled: adler.fourQuestions.q3Truth.trim().length > 0 },
                      { id: "q4", filled: adler.fourQuestions.q4Significance.trim().length > 0 },
                    ] as const;
                    const active = book.id === selectedBookId;
                    return (
                      <DeskContextMenuWrapper key={book.id} actions={bookContextActions(book)}>
                        <div
                          title="Double-click to open in Reading Carrel"
                          onDoubleClick={() => onOpenCarrel(book.id)}
                          className={`relative flex flex-col justify-between gap-2 rounded-lg border p-3 text-xs transition-colors ${
                            active
                              ? "border-primary bg-card shadow-sm"
                              : "border-border bg-card/75 hover:border-primary/50"
                          }`}
                        >
                        <FactionCorners paint={paint} />
                        <div className="space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => onSelectBook(book.id)}
                              className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                            >
                              {adler.coverDataUrl ? (
                                <img
                                  src={adler.coverDataUrl}
                                  alt={`${book.title} cover`}
                                  className="h-14 w-10 shrink-0 rounded border border-border object-cover shadow-xs"
                                />
                              ) : (
                                <div className="flex h-14 w-10 shrink-0 items-center justify-center rounded border border-border bg-muted/60 text-muted-foreground">
                                  <BookOpen size={14} aria-hidden="true" />
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="truncate font-semibold text-foreground">{book.title}</p>
                                <p className="truncate text-[11px] text-muted-foreground">
                                  {book.author || "Unknown author"}
                                </p>
                              </div>
                            </button>
                            <button
                              type="button"
                              aria-label={adler.pinned ? "Unpin from desk" : "Pin to desk"}
                              onClick={() => onTogglePin(book.id)}
                              onDoubleClick={(e) => e.stopPropagation()}
                              className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                            >
                              {adler.pinned ? <PinOff size={12} aria-hidden="true" /> : <Pin size={12} aria-hidden="true" />}
                            </button>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                            <span
                              className={`rounded px-1.5 py-0.5 font-medium capitalize ${
                                custodes
                                  ? "bg-[var(--desk-cloth)] text-[var(--desk-cloth-ink)]"
                                  : "bg-primary/15 text-primary"
                              }`}
                            >
                              {adler.adlerLevel}
                            </span>
                            <span className="rounded border border-border bg-background/70 px-1.5 py-0.5 font-medium text-foreground">
                              {pyramidTierBadgeLabel(adler.pyramidTier)}
                            </span>
                            <span
                              role="img"
                              aria-label={`${qCount} of 4 Adler questions answered`}
                              title={`${qCount} of 4 Adler questions answered`}
                              className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-muted-foreground"
                            >
                              <span>4Q</span>
                              <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                                {fourQDots.map((dot) => (
                                  <span
                                    key={dot.id}
                                    className={`inline-block h-1.5 w-1.5 rounded-full ${
                                      dot.filled ? "bg-primary" : "border border-muted-foreground/50 bg-transparent"
                                    }`}
                                  />
                                ))}
                              </span>
                            </span>
                            <span className="ml-auto font-mono text-muted-foreground">
                              {Math.round(adler.progressPercent)}%
                            </span>
                          </div>
                          <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full w-full origin-left bg-primary transition-transform"
                              style={{ transform: `scaleX(${Math.max(0, Math.min(100, Math.round(adler.progressPercent))) / 100})` }}
                            />
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenCarrel(book.id)}
                          onDoubleClick={(e) => e.stopPropagation()}
                          className="inline-flex w-full items-center justify-center gap-1 rounded border border-border bg-background py-1 text-[11px] font-medium hover:bg-accent"
                        >
                          <BookOpen size={11} aria-hidden="true" />
                          Resume in Carrel
                        </button>
                        </div>
                      </DeskContextMenuWrapper>
                    );
                  })}
                </div>
              </section>
            ) : null}

            {/* Shelf Filter Pills & Catalog */}
            <section className="space-y-2.5" aria-label="Full shelf catalog">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {(
                  [
                    { id: "all", label: "All" },
                    { id: "reading", label: "Reading" },
                    { id: "queued", label: "To Read" },
                    { id: "finished", label: "Finished" },
                    { id: "reference", label: "Reference" },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setFilter(pill.id)}
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] ${
                      filter === pill.id
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-muted-foreground hover:bg-accent"
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>

              {filteredBooks.length === 0 ? (
                <div className="relative overflow-hidden rounded-lg border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
                  <FactionWatermark paint={paint} roomId="library" />
                  <span className="relative z-10">
                    No books match this filter yet. Import a local EPUB/PDF/Markdown book, add a reference, or open Calibre-Web.
                  </span>
                </div>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {filteredBooks.map((book) => {
                    const adler = getBookAdler(adlerByBook, book.id);
                    const active = book.id === selectedBookId;
                    return (
                      <DeskContextMenuWrapper key={book.id} actions={bookContextActions(book)}>
                        <button
                          type="button"
                          title="Double-click to open in Reading Carrel"
                          onClick={() => {
                            onSelectBook(book.id);
                            setEditing(false);
                          }}
                          onDoubleClick={() => onOpenCarrel(book.id)}
                          className={`flex items-start gap-2.5 rounded-md border p-2.5 text-left text-xs transition-colors ${
                            active
                              ? "border-primary bg-accent/40"
                              : "border-border bg-card/60 hover:bg-accent/25"
                          }`}
                        >
                        {adler.coverDataUrl ? (
                          <img
                            src={adler.coverDataUrl}
                            alt={`${book.title} cover`}
                            className="h-14 w-10 shrink-0 rounded border border-border object-cover shadow-xs"
                          />
                        ) : (
                          <div className="flex h-14 w-10 shrink-0 items-center justify-center rounded border border-border bg-muted/60 text-muted-foreground">
                            <BookOpen size={14} aria-hidden="true" />
                          </div>
                        )}
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <div className="flex items-start justify-between gap-2">
                            <span className="line-clamp-1 font-semibold text-foreground">{book.title}</span>
                            <span className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[10px] uppercase text-muted-foreground">
                              {book.source_kind === "manual"
                                ? adler.audiobook != null
                                  ? "audio"
                                  : "ref"
                                : book.source_kind}
                            </span>
                          </div>
                          <span className="truncate text-[11px] text-muted-foreground">
                            {book.author || "Unknown author"}
                          </span>
                          <div className="mt-0.5 flex items-center justify-between text-[10px] text-muted-foreground">
                            <span>
                              {bookStatusLabel(book.status)} · {adler.adlerLevel}
                            </span>
                            <span>{book.note_count} note(s)</span>
                          </div>
                        </div>
                        </button>
                      </DeskContextMenuWrapper>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Right Book Dossier Panel */}
          <aside className="relative flex w-full shrink-0 flex-col border-t border-border bg-card/75 lg:w-96 lg:border-t-0 lg:border-l">
            <FactionCorners paint={paint} />
            {!selectedBook || !selectedAdler ? (
              <div className="relative flex flex-1 items-center justify-center overflow-hidden p-6 text-center text-xs text-muted-foreground">
                <FactionWatermark paint={paint} roomId="library" />
                <span className="relative z-10">
                  Select a book to inspect its Adler Dossier, quotes, and notes.
                </span>
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4 text-xs">
                {editing ? (
                  <form
                    className="space-y-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!editTitle.trim()) return;
                      if (editUrl.trim() && !isValidHttpUrl(editUrl)) {
                        pushToast("Reference URL must start with http:// or https://.", "error");
                        return;
                      }
                      void onUpdateBook(selectedBook, {
                        title: editTitle.trim(),
                        author: editAuthor.trim(),
                        status: editStatus,
                        url: editUrl.trim(),
                      }).then(() => setEditing(false));
                    }}
                  >
                    <input
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="w-full rounded border border-border bg-background px-2 py-1 font-medium"
                    />
                    <input
                      value={editAuthor}
                      onChange={(e) => setEditAuthor(e.target.value)}
                      placeholder="Author"
                      className="w-full rounded border border-border bg-background px-2 py-1"
                    />
                    <select
                      aria-label="Reading status"
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value)}
                      className="w-full rounded border border-border bg-background px-2 py-1"
                    >
                      <option value="reading">Reading</option>
                      <option value="queued">To Read</option>
                      <option value="finished">Finished</option>
                      <option value="reference">Reference</option>
                    </select>
                    <input
                      value={editUrl}
                      onChange={(e) => setEditUrl(e.target.value)}
                      placeholder="Reference https:// URL"
                      className="w-full rounded border border-border bg-background px-2 py-1"
                    />
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditing(false)}
                        className="rounded border border-border px-2.5 py-1 hover:bg-accent"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="rounded bg-primary px-2.5 py-1 font-medium text-primary-foreground"
                      >
                        Save
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="flex shrink-0 flex-col items-center gap-1">
                          {selectedAdler.coverDataUrl ? (
                            <img
                              src={selectedAdler.coverDataUrl}
                              alt={`${selectedBook.title} cover`}
                              className="h-20 w-14 rounded border border-border object-cover shadow-sm"
                            />
                          ) : (
                            <div className="flex h-20 w-14 items-center justify-center rounded border border-dashed border-border bg-muted/50 text-muted-foreground">
                              <BookOpen size={18} aria-hidden="true" />
                            </div>
                          )}
                          <input
                            ref={coverInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.currentTarget.files?.[0];
                              e.currentTarget.value = "";
                              if (!file) return;
                              if (file.size <= 0 || file.size > MAX_COVER_UPLOAD_BYTES) {
                                pushToast("Cover image must be PNG, JPEG, or WebP and at most 5 MiB.", "error");
                                return;
                              }
                              const targetBookId = selectedBook.id;
                              void (async () => {
                                const bytes = new Uint8Array(await file.arrayBuffer());
                                if (!validateCoverImageBytes(bytes)) {
                                  pushToast("Invalid cover format. Only PNG, JPEG, and WebP images are allowed.", "error");
                                  return;
                                }
                                const safeBlob = createSafeCoverBlob(bytes);
                                if (!safeBlob) {
                                  pushToast("Invalid cover image.", "error");
                                  return;
                                }
                                const dataUrl = await resizeImageSourceToCoverDataUrl(safeBlob);
                                if (!dataUrl) {
                                  pushToast("Could not process cover image (max 4096×4096 px).", "error");
                                  return;
                                }
                                onUpdateAdler(targetBookId, (cur) => ({
                                  ...cur,
                                  coverDataUrl: dataUrl,
                                }));
                                setConfirmRemoveCoverBookId(null);
                                pushToast("Book cover updated.", "success");
                              })();
                            }}
                          />
                          <div className="flex flex-col items-center gap-1">
                            <button
                              type="button"
                              title="Upload custom book cover"
                              onClick={() => coverInputRef.current?.click()}
                              className="inline-flex items-center gap-0.5 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] hover:bg-accent"
                            >
                              <ImagePlus size={10} aria-hidden="true" />
                              Upload Cover
                            </button>
                            {selectedAdler.coverDataUrl ? (
                              confirmRemoveCoverBookId === selectedBook.id ? (
                                <div className="flex items-center gap-1 text-[10px]">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onUpdateAdler(selectedBook.id, (cur) => ({
                                        ...cur,
                                        coverDataUrl: "",
                                      }));
                                      setConfirmRemoveCoverBookId(null);
                                      pushToast("Book cover removed.", "info");
                                    }}
                                    className="rounded bg-destructive px-1.5 py-0.5 font-medium text-destructive-foreground hover:opacity-90"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmRemoveCoverBookId(null)}
                                    className="rounded border border-border bg-background px-1.5 py-0.5 hover:bg-accent"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  title="Remove book cover"
                                  onClick={() => setConfirmRemoveCoverBookId(selectedBook.id)}
                                  className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-destructive"
                                >
                                  <Trash2 size={10} aria-hidden="true" />
                                  Remove Cover
                                </button>
                              )
                            ) : null}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <h2 className="text-base font-semibold text-foreground">{selectedBook.title}</h2>
                          <p className="text-muted-foreground">
                            {selectedBook.author || "Unknown author"} · {bookStatusLabel(selectedBook.status)}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          aria-label="Edit book metadata"
                          onClick={() => {
                            setEditTitle(selectedBook.title);
                            setEditAuthor(selectedBook.author);
                            setEditStatus(selectedBook.status);
                            setEditUrl(selectedBook.source_url);
                            setEditing(true);
                          }}
                          className="rounded p-1 hover:bg-accent"
                        >
                          <Pencil size={13} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label="Delete book"
                          onClick={() => onDeleteBookRequest(selectedBook)}
                          className="rounded p-1 text-destructive hover:bg-destructive/10"
                        >
                          <Trash2 size={13} aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenCarrel(selectedBook.id)}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded bg-primary px-3 py-1.5 font-medium text-primary-foreground hover:opacity-90"
                      >
                        <BookOpen size={13} aria-hidden="true" />
                        Open in Carrel
                      </button>
                      <button
                        type="button"
                        onClick={onOpenExport}
                        className="inline-flex items-center gap-1 rounded border border-border bg-background px-2.5 py-1.5 hover:bg-accent"
                      >
                        <Download size={13} aria-hidden="true" />
                        Export
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onAskAgent(
                            "study_coach",
                            `[Book Dossier — "${selectedBook.title}"]\nAdler Level: ${selectedAdler.adlerLevel}\nQ1: ${selectedAdler.fourQuestions.q1Whole || "(not written yet)"}\n\nPress my understanding with 3 Socratic questions without summarizing the book.`,
                          )
                        }
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-border bg-background px-2 py-1 hover:bg-accent"
                      >
                        <Sparkles size={12} aria-hidden="true" />
                        Ask {studyCoachLabel}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onAskAgent(
                            "research",
                            `[Book Dossier — "${selectedBook.title}" by ${selectedBook.author}]\nSearch my Obsidian wiki for notes or references related to this book.`,
                          )
                        }
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-border bg-background px-2 py-1 hover:bg-accent"
                      >
                        <BookOpen size={12} aria-hidden="true" />
                        Ask {researchLabel}
                      </button>
                      {selectedBook.source_url ? (
                        <button
                          type="button"
                          onClick={() => openExternalReference(selectedBook.source_url)}
                          className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 hover:bg-accent"
                        >
                          <ExternalLink size={12} aria-hidden="true" />
                          URL
                        </button>
                      ) : null}
                    </div>

                    {/* Audiobook Attachment & Quick Play */}
                    <div className="space-y-1.5 rounded border border-border bg-background/60 p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                          <Headphones size={12} aria-hidden="true" />
                          Audiobook
                        </span>
                        {selectedAdler.audiobook ? (
                          <span className="text-[10px] text-muted-foreground">
                            {selectedAdler.audiobook.tracks.length} track
                            {selectedAdler.audiobook.tracks.length === 1 ? "" : "s"}
                          </span>
                        ) : null}
                      </div>
                      {selectedAdler.audiobook ? (
                        <div className="space-y-1.5">
                          <p className="truncate text-[11px] text-muted-foreground">
                            Track {selectedAdler.audiobook.trackIndex + 1} ·{" "}
                            {selectedAdler.audiobook.tracks[selectedAdler.audiobook.trackIndex]?.title ??
                              "Audio"}{" "}
                            ({formatAudioTime(selectedAdler.audiobook.positionSeconds)})
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                if (selectedAdler.audiobook) {
                                  audiobook.loadAndPlay(
                                    selectedBook.id,
                                    selectedBook.title,
                                    selectedAdler.audiobook,
                                    { autoplay: true },
                                  );
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90"
                            >
                              <Play size={11} aria-hidden="true" />
                              Play
                            </button>
                            {confirmDetachAudioBookId === selectedBook.id ? (
                              <div className="ml-auto flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDetachAudioBookId(null);
                                    onDetachAudiobook(selectedBook.id);
                                  }}
                                  className="rounded bg-destructive px-2 py-1 text-[11px] font-medium text-destructive-foreground"
                                >
                                  Confirm Detach
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDetachAudioBookId(null)}
                                  className="rounded border border-border bg-background px-2 py-1 text-[11px] hover:bg-accent"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDetachAudioBookId(selectedBook.id)}
                                className="ml-auto rounded border border-border bg-background px-2 py-1 text-[11px] text-muted-foreground hover:text-destructive"
                              >
                                Detach
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onAttachAudiobook(selectedBook.id, "file")}
                            className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] hover:bg-accent"
                          >
                            <Headphones size={11} aria-hidden="true" />
                            Attach File
                          </button>
                          <button
                            type="button"
                            onClick={() => onAttachAudiobook(selectedBook.id, "folder")}
                            className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] hover:bg-accent"
                          >
                            <FolderOpen size={11} aria-hidden="true" />
                            Attach Folder
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Adler Level, Genre & Pyramid Tier Selectors */}
                    <div className="grid grid-cols-3 gap-1.5">
                      <select
                        aria-label="Dossier Adler level"
                        value={selectedAdler.adlerLevel}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v === "elementary" || v === "inspectional" || v === "analytical" || v === "syntopical") {
                            const nextLevel: AdlerLevel = v;
                            onUpdateAdler(selectedBook.id, (cur) => ({ ...cur, adlerLevel: nextLevel }));
                          }
                        }}
                        className="rounded border border-border bg-background px-1.5 py-1 text-[11px]"
                      >
                        {ADLER_LEVEL_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label="Dossier book genre"
                        value={selectedAdler.genre}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (
                            v === "general" ||
                            v === "philosophy" ||
                            v === "practical" ||
                            v === "history" ||
                            v === "science" ||
                            v === "literature"
                          ) {
                            const nextGenre: BookGenre = v;
                            onUpdateAdler(selectedBook.id, (cur) => ({ ...cur, genre: nextGenre }));
                          }
                        }}
                        className="rounded border border-border bg-background px-1.5 py-1 text-[11px]"
                      >
                        {BOOK_GENRE_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label="Dossier pyramid tier"
                        value={selectedAdler.pyramidTier}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v === "skim" || v === "one-read" || v === "inexhaustible") {
                            const nextTier: PyramidTier = v;
                            onUpdateAdler(selectedBook.id, (cur) => ({ ...cur, pyramidTier: nextTier }));
                          }
                        }}
                        className="rounded border border-border bg-background px-1.5 py-1 text-[11px]"
                      >
                        {PYRAMID_TIER_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <label className="block space-y-1">
                      <span className="font-medium text-muted-foreground">Book Description / Why I&apos;m Reading</span>
                      <textarea
                        rows={3}
                        value={selectedAdler.description}
                        onChange={(e) => onUpdateDescription(selectedBook.id, e.target.value)}
                        placeholder="Brief description or your goal for reading this book..."
                        className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs outline-none focus:border-primary"
                      />
                    </label>

                    {selectedAdler.xray.wholeSummary.trim() || selectedAdler.xray.classification.trim() ? (
                      <div className="space-y-1 rounded border border-border bg-background/50 p-2.5">
                        <p className="font-semibold text-foreground">Inspectional X-Ray</p>
                        {selectedAdler.xray.classification.trim() ? (
                          <p className="text-[11px] text-muted-foreground">
                            Kind: {selectedAdler.xray.classification}
                          </p>
                        ) : null}
                        {selectedAdler.xray.wholeSummary.trim() ? (
                          <p className="text-foreground">{selectedAdler.xray.wholeSummary}</p>
                        ) : null}
                      </div>
                    ) : null}

                    {selectedAdler.terms.length > 0 ? (
                      <div className="space-y-1">
                        <p className="font-semibold text-foreground">
                          Key Terms ({selectedAdler.terms.length})
                        </p>
                        <div className="flex flex-wrap gap-1">
                          {selectedAdler.terms.slice(0, 6).map((t) => (
                            <span
                              key={t.id}
                              title={t.meaning}
                              className="rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium"
                            >
                              {t.term}
                            </span>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    <div className="grid grid-cols-3 gap-1.5 text-center">
                      <div className="rounded border border-border bg-background/60 p-2">
                        <p className="font-semibold text-foreground">{selectedHighlights.length}</p>
                        <p className="text-[10px] text-muted-foreground">Quotes</p>
                      </div>
                      <div className="rounded border border-border bg-background/60 p-2">
                        <p className="font-semibold text-foreground">{selectedNotes.length}</p>
                        <p className="text-[10px] text-muted-foreground">Notes</p>
                      </div>
                      <div className="rounded border border-border bg-background/60 p-2">
                        <p className="font-semibold text-foreground">
                          {countFourQuestionsAnswered(selectedAdler.fourQuestions)}/4
                        </p>
                        <p className="text-[10px] text-muted-foreground">Adler 4Q</p>
                      </div>
                    </div>

                    {selectedHighlights.length > 0 ? (
                      <div className="space-y-1.5">
                        <p className="font-semibold text-foreground">Recent Quotations</p>
                        {selectedHighlights.slice(0, 4).map((h) => (
                          <div key={h.id} className="rounded border border-border bg-background/50 p-2">
                            <p className="line-clamp-3 text-foreground">“{h.text}”</p>
                            <span className="font-mono text-[10px] text-muted-foreground">{h.location}</span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
