import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { useDeskToast } from "@/components/ui/toast";
import { registerBeforeDeskLock } from "./App";
import { useCommandUndo } from "@/desk/commandUndo";
import { useRoomUiSelector } from "@/desk/roomUiState";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { useAudiobookControls } from "./focus/audiobookPlayer";
import { ConfirmDialog } from "./ConfirmDialog";
import {
  useOpenAgentDrawer,
  usePublishDeskContext,
  usePublishScope,
  useStoreRefresh,
} from "./conclave/deskScope";
import {
  useDesk,
  errorMessage,
  type AgentSummary,
  type AudioBookmark,
  type BoardRecord,
  type BookAdlerState,
  type BookSourceKind,
  type CalibreConfig,
  type CalibreEndpointKey,
  type LibrarySearchResult,
  type MarkInk,
  type MarkRole,
  type ReaderBook,
  type ReaderHighlight,
  type ReaderNote,
} from "./desk";
import { AthenaeumHall } from "./library/AthenaeumHall";
import { extractBookCoverDataUrl } from "./library/coverUtils";
import { ExportDossierModal } from "./library/ExportDossierModal";
import {
  libraryAgentRoleLabel,
  resolveLibraryAgents,
  type LibraryAgentRole,
} from "./library/libraryAgents";
import {
  DEFAULT_CALIBRE_CONFIG,
  defaultLocationForMode,
  getBookAdler,
  highlightMetaKey,
  noteMetaKey,
} from "./library/libraryModel";
import { ReadingCarrel, type CarrelSourceMode } from "./library/ReadingCarrel";

type LibrarySpace = "hall" | "carrel";

function safeError(err: unknown): string {
  return sanitizeDiagnosticsText(errorMessage(err));
}

function inferKindFromPath(path: string): BookSourceKind | null {
  const lower = path.toLowerCase();
  if (lower.endsWith(".pdf")) return "pdf";
  if (lower.endsWith(".epub")) return "epub";
  if (lower.endsWith(".md")) return "md";
  return null;
}

function titleFromPath(path: string): string {
  const base = path.split(/[\\/]/).filter(Boolean).pop() ?? "Untitled";
  return base.replace(/\.(pdf|epub|md|m4b|mp3|ogg|opus|flac|wav)$/i, "");
}

const AUDIO_FILE_EXTENSIONS = ["m4b", "mp3", "ogg", "opus", "flac", "wav"];

export function Reader() {
  const desk = useDesk();
  const { pushToast } = useDeskToast();
  const { registerUndo } = useCommandUndo();
  const openAgentDrawer = useOpenAgentDrawer();
  const audiobook = useAudiobookControls();
  const [searchParams, setSearchParams] = useSearchParams();
  const libraryStudyCoachAgentId = useRoomUiSelector((s) => s.libraryStudyCoachAgentId);
  const libraryResearchAgentId = useRoomUiSelector((s) => s.libraryResearchAgentId);

  const [space, setSpace] = useState<LibrarySpace>("hall");
  const [carrelSource, setCarrelSource] = useState<CarrelSourceMode>("local");

  const [books, setBooks] = useState<ReaderBook[]>([]);
  const booksRef = useRef<ReaderBook[]>([]);
  booksRef.current = books;
  const [bookId, setBookId] = useState<number | null>(null);
  const [notes, setNotes] = useState<ReaderNote[]>([]);
  const [marks, setMarks] = useState<ReaderHighlight[]>([]);
  const [boards, setBoards] = useState<BoardRecord[]>([]);
  const [agents, setAgents] = useState<AgentSummary[]>([]);

  const [adlerByBook, setAdlerByBook] = useState<Record<string, BookAdlerState>>({});
  const latestAdlerRef = useRef<Record<string, BookAdlerState>>({});
  latestAdlerRef.current = adlerByBook;
  const saveTimersRef = useRef<Map<number, number>>(new Map());
  const pendingPayloadsRef = useRef<Map<number, BookAdlerState>>(new Map());
  const lockedRef = useRef(false);

  const [calibreConfig, setCalibreConfig] = useState<CalibreConfig>(DEFAULT_CALIBRE_CONFIG);
  const [search, setSearch] = useState("");
  const [searchResult, setSearchResult] = useState<LibrarySearchResult | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<ReaderBook | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadInitial = useCallback(async () => {
    try {
      const [bookList, adlerSnap, boardList, agentList] = await Promise.all([
        desk.listBooks(),
        desk.libraryAdlerLoad(),
        desk.listBoards(),
        desk.listAgents().catch((): AgentSummary[] => []),
      ]);
      setBooks(bookList);
      setAdlerByBook(adlerSnap.books);
      setCalibreConfig(adlerSnap.calibre);
      setBoards(boardList);
      setAgents(agentList);
      setBookId((cur) => {
        if (cur !== null && bookList.some((b) => b.id === cur)) {
          return cur;
        }
        return bookList[0]?.id ?? null;
      });
    } catch (err: unknown) {
      setError(safeError(err));
    }
  }, [desk]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  useStoreRefresh(() => {
    void loadInitial();
  });

  // Support Status Bar Jump-to-Book via /library?book=<id>
  const requestedBookParam = searchParams.get("book");
  useEffect(() => {
    if (!requestedBookParam || books.length === 0) {
      return;
    }
    const parsedId = Number(requestedBookParam);
    if (!Number.isInteger(parsedId) || parsedId <= 0) {
      return;
    }
    if (books.some((b) => b.id === parsedId)) {
      setBookId(parsedId);
      setCarrelSource("local");
      setSpace("carrel");
      const next = new URLSearchParams(searchParams);
      next.delete("book");
      setSearchParams(next, { replace: true });
    }
  }, [requestedBookParam, books, searchParams, setSearchParams]);

  // Keep a synchronous lock guard so unmount flush never writes against a locked host
  useEffect(() => {
    const cancelPending = () => {
      lockedRef.current = true;
      for (const id of saveTimersRef.current.values()) {
        window.clearTimeout(id);
      }
      saveTimersRef.current.clear();
      pendingPayloadsRef.current.clear();
    };
    const unsubBeforeLock = registerBeforeDeskLock(cancelPending);
    const unsubAuth = desk.subscribe("auth-updated", (payload) => {
      if (payload?.locked === true) {
        cancelPending();
      }
    });
    return () => {
      unsubBeforeLock();
      unsubAuth();
    };
  }, [desk]);

  // Unmount cleanup: flush pending debounced Adler saves when unlocked, swallowing lock races
  useEffect(() => {
    const timers = saveTimersRef.current;
    const pending = pendingPayloadsRef.current;
    return () => {
      for (const id of timers.values()) {
        window.clearTimeout(id);
      }
      timers.clear();
      if (!lockedRef.current && pending.size > 0) {
        for (const [id, payload] of pending.entries()) {
          void desk.libraryAdlerSaveBook(id, payload).catch(() => undefined);
        }
      }
      pending.clear();
    };
  }, [desk]);

  // Load notes & highlights for the active book
  useEffect(() => {
    if (bookId === null) {
      setNotes([]);
      setMarks([]);
      return;
    }
    let cancelled = false;
    void Promise.all([desk.listBookNotes(bookId), desk.listBookHighlights(bookId)])
      .then(([noteRows, markRows]) => {
        if (!cancelled) {
          setNotes(noteRows);
          setMarks(markRows);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(safeError(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [bookId, desk]);

  // Debounced Library search
  useEffect(() => {
    const q = search.trim();
    if (q.length === 0) {
      setSearchResult(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void desk
        .searchLibrary(q)
        .then(setSearchResult)
        .catch((err: unknown) => setError(safeError(err)));
    }, 150);
    return () => window.clearTimeout(timer);
  }, [desk, search]);

  const activeBook = books.find((b) => b.id === bookId) ?? null;
  const activeAdler = activeBook ? getBookAdler(adlerByBook, activeBook.id) : null;

  usePublishScope(
    activeBook
      ? {
          scopeType: "book",
          scopeId: String(activeBook.id),
          label: `${activeBook.title}${activeBook.author ? ` — ${activeBook.author}` : ""}`,
          dirty: false,
        }
      : null,
  );

  usePublishDeskContext(() => {
    if (!activeBook) return {};
    const hlText = marks
      .map((h) => (h.location ? `[${h.location}] ${h.text}` : h.text))
      .join("\n");
    const adlerParts: string[] = [];
    if (activeAdler?.xray?.wholeSummary) {
      adlerParts.push(`Summary: ${activeAdler.xray.wholeSummary}`);
    }
    if (activeAdler?.terms?.length) {
      adlerParts.push(
        `Terms: ${activeAdler.terms.map((t) => `${t.term} (${t.meaning})`).join("; ")}`,
      );
    }
    if (activeAdler?.arguments?.length) {
      adlerParts.push(
        `Arguments: ${activeAdler.arguments.map((a) => `${a.premise} => ${a.conclusion}`).join("; ")}`,
      );
    }
    return {
      bookTitle: activeBook.author ? `${activeBook.title} — ${activeBook.author}` : activeBook.title,
      bookHighlights: hlText,
      bookAdlerSummary: adlerParts.join("\n"),
    };
  });

  // Serialized debounced sidecar persistence so position saves never clobber Study Rail edits
  const updateBookAdler = useCallback(
    (targetBookId: number, updater: (cur: BookAdlerState) => BookAdlerState) => {
      const current = getBookAdler(latestAdlerRef.current, targetBookId);
      const next = updater(current);
      const nextMap = { ...latestAdlerRef.current, [String(targetBookId)]: next };
      latestAdlerRef.current = nextMap;
      setAdlerByBook(nextMap);

      const existing = saveTimersRef.current.get(targetBookId);
      if (existing !== undefined) {
        window.clearTimeout(existing);
      }
      pendingPayloadsRef.current.set(targetBookId, next);
      const timer = window.setTimeout(() => {
        saveTimersRef.current.delete(targetBookId);
        const toSave = pendingPayloadsRef.current.get(targetBookId);
        pendingPayloadsRef.current.delete(targetBookId);
        if (toSave && !lockedRef.current) {
          void desk.libraryAdlerSaveBook(targetBookId, toSave).catch((err: unknown) => {
            if (!lockedRef.current) {
              pushToast(safeError(err), "error");
            }
          });
        }
      }, 350);
      saveTimersRef.current.set(targetBookId, timer);
    },
    [desk, pushToast],
  );

  const handlePositionChange = useCallback(
    (targetBookId: number, location: string, percent: number) => {
      updateBookAdler(targetBookId, (cur) => {
        if (cur.lastLocation === location && Math.round(cur.progressPercent) === Math.round(percent)) {
          return cur;
        }
        return {
          ...cur,
          lastLocation: location,
          progressPercent: Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : cur.progressPercent,
        };
      });
    },
    [updateBookAdler],
  );

  async function handleImportLocalBook() {
    if (!desk.isDesktop) {
      pushToast("Importing local .epub/.pdf/.md books requires the desktop app.", "info");
      return;
    }
    try {
      const picked = await desk.pickFile({
        title: "Import Local Book (.epub, .pdf, .md)",
        filters: [{ name: "Books", extensions: ["epub", "pdf", "md"] }],
      });
      if (!picked) {
        return;
      }
      const kind = inferKindFromPath(picked);
      if (!kind) {
        pushToast("Only .epub, .pdf, and .md files are supported.", "error");
        return;
      }
      const title = titleFromPath(picked);
      const created = await desk.addBookWithSource(title, "", kind, picked, "");
      const nextBooks = [created, ...booksRef.current];
      booksRef.current = nextBooks;
      setBooks(nextBooks);
      setBookId(created.id);
      pushToast(`Imported "${created.title}".`, "success");

      if (created.source_kind === "epub" || created.source_kind === "pdf") {
        const targetId = created.id;
        const targetKind = created.source_kind;
        void (async () => {
          try {
            const bytes = await desk.readBookFile(targetId);
            const dataUrl = await extractBookCoverDataUrl(bytes, targetKind);
            if (!dataUrl) return;
            if (!booksRef.current.some((b) => b.id === targetId)) return;
            if (latestAdlerRef.current[String(targetId)]?.coverDataUrl) return;
            updateBookAdler(targetId, (prev) =>
              prev.coverDataUrl ? prev : { ...prev, coverDataUrl: dataUrl },
            );
          } catch {
            // Cover extraction is best-effort; import already succeeded.
          }
        })();
      }
    } catch (err: unknown) {
      pushToast(safeError(err), "error");
    }
  }

  async function handleRelocateActiveBook() {
    if (!activeBook || !desk.isDesktop) return;
    try {
      const picked = await desk.pickFile({
        title: `Relocate "${activeBook.title}"`,
        filters: [{ name: "Books", extensions: ["epub", "pdf", "md"] }],
      });
      if (!picked) return;
      const updated = await desk.updateBook(
        activeBook.id,
        activeBook.title,
        activeBook.author,
        activeBook.status,
        picked,
        activeBook.source_url,
      );
      setBooks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      pushToast("Book file relocated.", "success");
    } catch (err: unknown) {
      pushToast(safeError(err), "error");
    }
  }

  async function handleAddReferenceBook(title: string, author: string, url: string) {
    try {
      const kind: BookSourceKind = url ? "url" : "manual";
      const created = await desk.addBookWithSource(title, author, kind, "", url);
      setBooks((prev) => [created, ...prev]);
      setBookId(created.id);
      pushToast(`Added "${created.title}".`, "success");
    } catch (err: unknown) {
      pushToast(safeError(err), "error");
    }
  }

  async function handleAttachAudiobook(targetBookId: number, mode: "file" | "folder") {
    if (!desk.isDesktop) {
      pushToast("Attaching local audiobooks requires the desktop app.", "info");
      return;
    }
    try {
      const picked =
        mode === "folder"
          ? await desk.pickDirectory({ title: "Select Audiobook Chapter Folder" })
          : await desk.pickFile({
              title: "Select Audiobook File",
              filters: [{ name: "Audio Files", extensions: AUDIO_FILE_EXTENSIONS }],
            });
      if (!picked) {
        return;
      }
      const updatedAdler = await desk.libraryAttachAudiobook(targetBookId, picked);
      const nextMap = { ...latestAdlerRef.current, [String(targetBookId)]: updatedAdler };
      latestAdlerRef.current = nextMap;
      setAdlerByBook(nextMap);
      const count = updatedAdler.audiobook?.tracks.length ?? 0;
      pushToast(
        `Attached audiobook (${count} track${count === 1 ? "" : "s"}).`,
        "success",
      );
    } catch (err: unknown) {
      pushToast(safeError(err), "error");
    }
  }

  async function handleDetachAudiobook(targetBookId: number) {
    try {
      const { book: updatedAdler, undoToken } = await desk.libraryDetachAudiobook(targetBookId);
      audiobook.clearIfBookMatches(targetBookId);
      const nextMap = { ...latestAdlerRef.current, [String(targetBookId)]: updatedAdler };
      latestAdlerRef.current = nextMap;
      setAdlerByBook(nextMap);
      if (undoToken) {
        registerUndo({
          label: "Detached audiobook",
          undo: async () => {
            const restored = await desk.libraryUndoDetachAudiobook(undoToken);
            const restoredMap = { ...latestAdlerRef.current, [String(targetBookId)]: restored };
            latestAdlerRef.current = restoredMap;
            setAdlerByBook(restoredMap);
            pushToast("Audiobook restored.", "success");
          },
        });
      } else {
        pushToast("Audiobook detached.", "info");
      }
    } catch (err: unknown) {
      pushToast(safeError(err), "error");
    }
  }

  async function handleAddAudiobookBook(mode: "file" | "folder") {
    if (!desk.isDesktop) {
      pushToast("Adding local audiobooks requires the desktop app.", "info");
      return;
    }
    try {
      const picked =
        mode === "folder"
          ? await desk.pickDirectory({ title: "Add Audiobook Chapter Folder" })
          : await desk.pickFile({
              title: "Add Audiobook File",
              filters: [{ name: "Audio Files", extensions: AUDIO_FILE_EXTENSIONS }],
            });
      if (!picked) {
        return;
      }
      const title = titleFromPath(picked);
      const created = await desk.addBookWithSource(title, "", "manual", "", "");
      try {
        const updatedAdler = await desk.libraryAttachAudiobook(created.id, picked);
        const nextBooks = [created, ...booksRef.current];
        booksRef.current = nextBooks;
        setBooks(nextBooks);
        const nextMap = { ...latestAdlerRef.current, [String(created.id)]: updatedAdler };
        latestAdlerRef.current = nextMap;
        setAdlerByBook(nextMap);
        setBookId(created.id);
        pushToast(`Added audiobook "${created.title}".`, "success");
      } catch (attachErr: unknown) {
        await desk.deleteBook(created.id).catch(() => undefined);
        throw attachErr;
      }
    } catch (err: unknown) {
      pushToast(safeError(err), "error");
    }
  }

  async function handleUpdateBook(
    book: ReaderBook,
    patch: { title: string; author: string; status: string; url: string },
  ) {
    try {
      const updated = await desk.updateBook(
        book.id,
        patch.title,
        patch.author,
        patch.status,
        null,
        patch.url,
      );
      setBooks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      pushToast("Book details updated.", "success");
    } catch (err: unknown) {
      pushToast(safeError(err), "error");
    }
  }

  async function handleAddHighlight(
    targetBookId: number,
    text: string,
    location: string,
    meta: { ink: MarkInk; role: MarkRole; synthesis: string; topics: string[] },
  ) {
    try {
      const safeLoc = defaultLocationForMode(carrelSource === "calibre", location);
      const updated = await desk.addBookHighlight(targetBookId, text, safeLoc);
      setMarks(updated);
      const newest = updated[updated.length - 1];
      if (newest) {
        updateBookAdler(targetBookId, (cur) => ({
          ...cur,
          markMetas: {
            ...cur.markMetas,
            [highlightMetaKey(newest.id)]: meta,
          },
        }));
      }
      pushToast("Saved mark.", "success");
    } catch (err: unknown) {
      pushToast(safeError(err), "error");
    }
  }

  async function handleDeleteHighlight(id: number) {
    try {
      await desk.deleteBookHighlight(id);
      setMarks((prev) => prev.filter((m) => m.id !== id));
      if (bookId !== null) {
        const key = highlightMetaKey(id);
        const cur = getBookAdler(latestAdlerRef.current, bookId);
        if (key in cur.markMetas) {
          const nextMetas = { ...cur.markMetas };
          delete nextMetas[key];
          const nextMap = { ...latestAdlerRef.current, [String(bookId)]: { ...cur, markMetas: nextMetas } };
          latestAdlerRef.current = nextMap;
          setAdlerByBook(nextMap);
        }
      }
      pushToast("Highlight removed.", "info");
    } catch (err: unknown) {
      pushToast(safeError(err), "error");
    }
  }

  async function handleAddNote(targetBookId: number, content: string, location: string) {
    try {
      const safeLoc = defaultLocationForMode(carrelSource === "calibre", location);
      const updated = await desk.addBookNote(targetBookId, content, safeLoc);
      setNotes(updated);
      pushToast("Note saved.", "success");
    } catch (err: unknown) {
      pushToast(safeError(err), "error");
    }
  }

  async function handleDeleteNote(id: number) {
    try {
      await desk.deleteBookNote(id);
      setNotes((prev) => prev.filter((n) => n.id !== id));
      if (bookId !== null) {
        const key = noteMetaKey(id);
        const cur = getBookAdler(latestAdlerRef.current, bookId);
        if (key in cur.markMetas) {
          const nextMetas = { ...cur.markMetas };
          delete nextMetas[key];
          const nextMap = { ...latestAdlerRef.current, [String(bookId)]: { ...cur, markMetas: nextMetas } };
          latestAdlerRef.current = nextMap;
          setAdlerByBook(nextMap);
        }
      }
      pushToast("Note removed.", "info");
    } catch (err: unknown) {
      pushToast(safeError(err), "error");
    }
  }

  const handleAddAudioBookmark = useCallback(
    async (
      targetBookId: number,
      trackIndex: number,
      positionSeconds: number,
      label: string,
    ) => {
      try {
        const updatedAdler = await desk.libraryAudiobookAddBookmark(
          targetBookId,
          trackIndex,
          positionSeconds,
          label,
        );
        const nextMap = { ...latestAdlerRef.current, [String(targetBookId)]: updatedAdler };
        latestAdlerRef.current = nextMap;
        setAdlerByBook(nextMap);
        pushToast(`Saved audio bookmark (${label}).`, "success");
      } catch (err: unknown) {
        pushToast(safeError(err), "error");
      }
    },
    [desk, pushToast],
  );

  const handleDeleteAudioBookmark = useCallback(
    async (targetBookId: number, bookmark: AudioBookmark) => {
      try {
        const updatedAdler = await desk.libraryAudiobookDeleteBookmark(
          targetBookId,
          bookmark.id,
        );
        const nextMap = { ...latestAdlerRef.current, [String(targetBookId)]: updatedAdler };
        latestAdlerRef.current = nextMap;
        setAdlerByBook(nextMap);
        registerUndo({
          label: `Deleted bookmark ${bookmark.label}`,
          undo: async () => {
            const restored = await desk.libraryAudiobookAddBookmark(
              targetBookId,
              bookmark.trackIndex,
              bookmark.positionSeconds,
              bookmark.label,
            );
            const restoredMap = { ...latestAdlerRef.current, [String(targetBookId)]: restored };
            latestAdlerRef.current = restoredMap;
            setAdlerByBook(restoredMap);
            pushToast("Audio bookmark restored.", "success");
          },
        });
      } catch (err: unknown) {
        pushToast(safeError(err), "error");
      }
    },
    [desk, pushToast, registerUndo],
  );

  const resolvedAgents = useMemo(
    () =>
      resolveLibraryAgents(agents, {
        libraryStudyCoachAgentId,
        libraryResearchAgentId,
      }),
    [agents, libraryStudyCoachAgentId, libraryResearchAgentId],
  );
  const studyCoachLabel = libraryAgentRoleLabel("study_coach", resolvedAgents);
  const researchLabel = libraryAgentRoleLabel("research", resolvedAgents);

  const handleAskAgent = useCallback(
    (role: LibraryAgentRole, prompt: string) => {
      const targetAgent =
        role === "study_coach" ? resolvedAgents.studyCoach : resolvedAgents.research;
      if (targetAgent) {
        openAgentDrawer(prompt, { preferredAgentName: targetAgent.name });
      } else {
        openAgentDrawer(prompt);
      }
    },
    [openAgentDrawer, resolvedAgents],
  );

  return (
    <main className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-background text-foreground">
      {error ? (
        <div
          className="flex items-center justify-between border-b border-destructive/40 bg-destructive/10 px-4 py-1.5 text-xs text-destructive"
          role="alert"
        >
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="underline">
            Dismiss
          </button>
        </div>
      ) : null}

      {space === "hall" ? (
        <AthenaeumHall
          books={books}
          adlerByBook={adlerByBook}
          selectedBookId={bookId}
          selectedNotes={notes}
          selectedHighlights={marks}
          search={search}
          searchResult={searchResult}
          onSearchChange={setSearch}
          onSelectBook={setBookId}
          onOpenCarrel={(id) => {
            setBookId(id);
            setCarrelSource("local");
            setSpace("carrel");
          }}
          onOpenCalibre={() => {
            setCarrelSource("calibre");
            setSpace("carrel");
          }}
          onImportLocalBook={() => void handleImportLocalBook()}
          onAddAudiobook={(mode) => void handleAddAudiobookBook(mode)}
          onAttachAudiobook={(id, mode) => void handleAttachAudiobook(id, mode)}
          onDetachAudiobook={(id) => void handleDetachAudiobook(id)}
          onAddReferenceBook={handleAddReferenceBook}
          onUpdateBook={handleUpdateBook}
          onDeleteBookRequest={setConfirmDelete}
          onTogglePin={(id) =>
            updateBookAdler(id, (cur) => ({ ...cur, pinned: !cur.pinned }))
          }
          onUpdateDescription={(id, description) =>
            updateBookAdler(id, (cur) => ({ ...cur, description }))
          }
          onUpdateAdler={updateBookAdler}
          onOpenExport={() => setExportOpen(true)}
          onAskAgent={handleAskAgent}
          studyCoachLabel={studyCoachLabel}
          researchLabel={researchLabel}
        />
      ) : (
        <ReadingCarrel
          books={books}
          activeBook={activeBook}
          adler={activeAdler}
          notes={notes}
          highlights={marks}
          boards={boards}
          sourceMode={carrelSource}
          calibreConfig={calibreConfig}
          onBackToHall={() => setSpace("hall")}
          onChangeSourceMode={setCarrelSource}
          onSelectBook={setBookId}
          onSaveCalibreConfig={async (primaryUrl, lanUrl, activeEndpoint: CalibreEndpointKey) => {
            try {
              const saved = await desk.libraryCalibreSaveConfig(primaryUrl, lanUrl, activeEndpoint);
              setCalibreConfig(saved);
              return true;
            } catch (err: unknown) {
              pushToast(safeError(err), "error");
              return false;
            }
          }}
          onUpdateAdler={updateBookAdler}
          onPositionChange={handlePositionChange}
          onAddHighlight={handleAddHighlight}
          onDeleteHighlight={handleDeleteHighlight}
          onAddNote={handleAddNote}
          onDeleteNote={handleDeleteNote}
          onAddAudioBookmark={handleAddAudioBookmark}
          onDeleteAudioBookmark={handleDeleteAudioBookmark}
          onOpenExport={() => setExportOpen(true)}
          onRelocateBook={() => void handleRelocateActiveBook()}
          onAskAgent={handleAskAgent}
          studyCoachLabel={studyCoachLabel}
          researchLabel={researchLabel}
        />
      )}

      {activeBook && activeAdler ? (
        <ExportDossierModal
          open={exportOpen}
          book={activeBook}
          adler={activeAdler}
          notes={notes}
          highlights={marks}
          onClose={() => setExportOpen(false)}
        />
      ) : null}

      {confirmDelete ? (
        <ConfirmDialog
          title={`Remove “${confirmDelete.title}”?`}
          body="This deletes the book, its notes, highlights, and Adler study metadata from Library."
          confirmLabel="Remove"
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => {
            const target = confirmDelete;
            setConfirmDelete(null);
            void (async () => {
              try {
                const pending = saveTimersRef.current.get(target.id);
                if (pending !== undefined) {
                  window.clearTimeout(pending);
                  saveTimersRef.current.delete(target.id);
                }
                pendingPayloadsRef.current.delete(target.id);
                await desk.deleteBook(target.id);
                const remainingBooks = booksRef.current.filter((b) => b.id !== target.id);
                booksRef.current = remainingBooks;
                setBooks(remainingBooks);
                if (bookId === target.id) {
                  setBookId(remainingBooks[0]?.id ?? null);
                }
                setAdlerByBook((prev) => {
                  const next = { ...prev };
                  delete next[String(target.id)];
                  return next;
                });
                pushToast(`Removed "${target.title}".`, "info");
              } catch (err: unknown) {
                pushToast(safeError(err), "error");
              }
            })();
          }}
        />
      ) : null}
    </main>
  );
}
