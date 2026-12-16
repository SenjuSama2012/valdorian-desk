import type { LibraryHost } from "../slices";
import type {
  AudioBookmark,
  BookAdlerState,
  BookAudiobookState,
  CalibreConfig,
  MasteryItem,
  ReaderBook,
  ReaderHighlight,
  ReaderNote,
} from "../types";
import { normalizeSafeHttpUrl } from "../urlGuard";
import type { PreviewState } from "./state";

export function createPreviewLibraryHost(state: PreviewState): LibraryHost {
  let readerBooks: ReaderBook[] = [
    {
      id: 1,
      title: "How to Read a Book",
      author: "Mortimer J. Adler",
      status: "reading",
      note_count: 0,
      source_kind: "manual",
      source_path: "",
      source_url: "",
      updated_at: "2026-12-08T00:00:00.000Z",
    },
  ];
  let readerNotes: ReaderNote[] = [];
  let readerMarks: ReaderHighlight[] = [];
  let nextNoteId = 1;
  let nextMarkId = 1;
  let nextBookId = 2;

  let previewCalibreConfig: CalibreConfig = {
    primaryUrl: "",
    lanUrl: "",
    activeEndpoint: "primary",
  };
  const previewAdlerBooks: Record<string, BookAdlerState> = {};
  let detachedAudiobookUndo: {
    token: string;
    bookId: number;
    audiobook: BookAudiobookState;
  } | null = null;

  let masteryItems: MasteryItem[] = [];
  let nextMasteryId = 1;

  function listBooksSync(): ReaderBook[] {
    return readerBooks.map((book) => ({ ...book }));
  }

  function listNotesSync(bookId: number): ReaderNote[] {
    return readerNotes.filter((note) => note.book_id === bookId).map((note) => ({ ...note }));
  }

  function listHighlightsSync(bookId: number): ReaderHighlight[] {
    return readerMarks.filter((mark) => mark.book_id === bookId).map((mark) => ({ ...mark }));
  }

  return {
    async listBooks() {
      return listBooksSync();
    },

    async addBook(title, author) {
      const next: ReaderBook = {
        id: nextBookId,
        title: title.trim(),
        author: author.trim(),
        status: "reading",
        note_count: 0,
        source_kind: "manual",
        source_path: "",
        source_url: "",
        updated_at: state.nowStamp(),
      };
      readerBooks = [...readerBooks, next];
      nextBookId += 1;
      return listBooksSync();
    },

    async addBookWithSource(title, author, sourceKind, sourcePath, sourceUrl) {
      const trimmed = title.trim();
      if (trimmed.length === 0) {
        throw new Error("A book needs a title.");
      }
      const next: ReaderBook = {
        id: nextBookId,
        title: trimmed,
        author: author.trim(),
        status: "reading",
        note_count: 0,
        source_kind: sourceKind,
        source_path: sourcePath.trim(),
        source_url: sourceUrl.trim(),
        updated_at: state.nowStamp(),
      };
      nextBookId += 1;
      readerBooks = [next, ...readerBooks];
      return { ...next };
    },

    async updateBook(id, title, author, status, sourcePath, sourceUrl) {
      const trimmed = title.trim();
      if (trimmed.length === 0) {
        throw new Error("A book needs a title.");
      }
      const existing = readerBooks.find((book) => book.id === id);
      if (!existing) {
        throw new Error(`No book with id ${id}`);
      }
      const updated: ReaderBook = {
        ...existing,
        title: trimmed,
        author: author.trim(),
        status: status.trim().length > 0 ? status.trim() : existing.status,
        source_path: sourcePath !== null ? sourcePath.trim() : existing.source_path,
        source_url: sourceUrl !== null ? sourceUrl.trim() : existing.source_url,
        updated_at: state.nowStamp(),
      };
      readerBooks = readerBooks.map((book) => (book.id === id ? updated : book));
      return { ...updated };
    },

    async deleteBook(id) {
      const before = readerBooks.length;
      readerBooks = readerBooks.filter((book) => book.id !== id);
      if (readerBooks.length === before) {
        throw new Error(`No book with id ${id}`);
      }
      readerNotes = readerNotes.filter((note) => note.book_id !== id);
      readerMarks = readerMarks.filter((mark) => mark.book_id !== id);
    },

    async searchLibrary(query) {
      const needle = query.trim().toLowerCase();
      if (needle.length === 0) {
        return { books: listBooksSync(), notes: [], highlights: [] };
      }
      return {
        books: listBooksSync().filter(
          (book) =>
            book.title.toLowerCase().includes(needle) ||
            book.author.toLowerCase().includes(needle) ||
            book.source_url.toLowerCase().includes(needle),
        ),
        notes: readerNotes
          .filter(
            (note) =>
              note.content.toLowerCase().includes(needle) ||
              note.location.toLowerCase().includes(needle),
          )
          .map((note) => ({ ...note })),
        highlights: readerMarks
          .filter(
            (mark) =>
              mark.text.toLowerCase().includes(needle) ||
              mark.location.toLowerCase().includes(needle),
          )
          .map((mark) => ({ ...mark })),
      };
    },

    async listBookNotes(bookId) {
      return listNotesSync(bookId);
    },

    async addBookNote(bookId, content, location) {
      readerNotes = [
        ...readerNotes,
        { id: nextNoteId, book_id: bookId, content: content.trim(), location: location.trim() },
      ];
      nextNoteId += 1;
      return listNotesSync(bookId);
    },

    async updateBookNote(id, content, location) {
      const existing = readerNotes.find((note) => note.id === id);
      if (!existing) {
        throw new Error(`No note with id ${id}`);
      }
      const updated = { ...existing, content: content.trim(), location: location.trim() };
      readerNotes = readerNotes.map((note) => (note.id === id ? updated : note));
      return { ...updated };
    },

    async deleteBookNote(id) {
      readerNotes = readerNotes.filter((note) => note.id !== id);
    },

    async listBookHighlights(bookId) {
      return listHighlightsSync(bookId);
    },

    async addBookHighlight(bookId, text, location) {
      readerMarks = [
        ...readerMarks,
        { id: nextMarkId, book_id: bookId, text: text.trim(), location: location.trim() },
      ];
      nextMarkId += 1;
      return listHighlightsSync(bookId);
    },

    async updateBookHighlight(id, text, location) {
      const existing = readerMarks.find((mark) => mark.id === id);
      if (!existing) {
        throw new Error(`No highlight with id ${id}`);
      }
      const updated = { ...existing, text: text.trim(), location: location.trim() };
      readerMarks = readerMarks.map((mark) => (mark.id === id ? updated : mark));
      return { ...updated };
    },

    async deleteBookHighlight(id) {
      readerMarks = readerMarks.filter((mark) => mark.id !== id);
    },

    async readBookFile() {
      throw new Error("Local file reading is only available in the desktop app.");
    },

    async libraryAdlerLoad() {
      return {
        schemaVersion: 1,
        calibre: { ...previewCalibreConfig },
        books: { ...previewAdlerBooks },
      };
    },

    async libraryAdlerSaveBook(bookId, bookState) {
      previewAdlerBooks[String(bookId)] = bookState;
      return bookState;
    },

    async libraryAdlerDeleteBook(bookId) {
      delete previewAdlerBooks[String(bookId)];
    },

    async libraryAttachAudiobook() {
      throw new Error("Attaching local audiobooks requires the desktop app.");
    },

    async libraryDetachAudiobook(bookId) {
      const existing = previewAdlerBooks[String(bookId)];
      if (!existing) {
        throw new Error("Book study state not found.");
      }
      const prevAudio = existing.audiobook ?? null;
      const undoToken = prevAudio ? `preview-undo-${bookId}-${Date.now()}` : "";
      if (prevAudio) {
        detachedAudiobookUndo = { token: undoToken, bookId, audiobook: { ...prevAudio } };
      }
      const next: BookAdlerState = { ...existing, audiobook: null };
      previewAdlerBooks[String(bookId)] = next;
      return { book: next, undoToken };
    },

    async libraryUndoDetachAudiobook(token) {
      if (!detachedAudiobookUndo || detachedAudiobookUndo.token !== token) {
        throw new Error("Audiobook undo token is invalid or expired.");
      }
      const { bookId, audiobook } = detachedAudiobookUndo;
      detachedAudiobookUndo = null;
      const existing = previewAdlerBooks[String(bookId)];
      if (!existing) {
        throw new Error("Book study state not found.");
      }
      const restored: BookAdlerState = { ...existing, audiobook };
      previewAdlerBooks[String(bookId)] = restored;
      return restored;
    },

    async libraryAudiobookAddBookmark(bookId, trackIndex, positionSeconds, label) {
      const existing = previewAdlerBooks[String(bookId)];
      if (!existing || !existing.audiobook) {
        throw new Error("No audiobook attached to this book.");
      }
      if (!Number.isFinite(positionSeconds) || positionSeconds < 0) {
        throw new Error("Bookmark position must be a non-negative finite number.");
      }
      const trimmedLabel = label.trim().slice(0, 240);
      const nextBookmark: AudioBookmark = {
        id: `abm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        trackIndex,
        positionSeconds,
        label: trimmedLabel || "Audio bookmark",
        createdAt: new Date().toISOString(),
      };
      const prevBookmarks = existing.audiobook.audioBookmarks ?? [];
      if (prevBookmarks.length >= 500) {
        throw new Error("Maximum audio bookmark limit reached.");
      }
      const next: BookAdlerState = {
        ...existing,
        audiobook: {
          ...existing.audiobook,
          audioBookmarks: [...prevBookmarks, nextBookmark],
        },
      };
      previewAdlerBooks[String(bookId)] = next;
      return next;
    },

    async libraryAudiobookDeleteBookmark(bookId, bookmarkId) {
      const existing = previewAdlerBooks[String(bookId)];
      if (!existing || !existing.audiobook) {
        throw new Error("No audiobook attached to this book.");
      }
      const prevBookmarks = existing.audiobook.audioBookmarks ?? [];
      const next: BookAdlerState = {
        ...existing,
        audiobook: {
          ...existing.audiobook,
          audioBookmarks: prevBookmarks.filter((b) => b.id !== bookmarkId),
        },
      };
      previewAdlerBooks[String(bookId)] = next;
      return next;
    },

    async libraryAudiobookSaveProgress() {
      throw new Error("Audiobook playback requires the desktop app.");
    },

    async libraryCalibreSaveConfig(primaryUrl, lanUrl, activeEndpoint) {
      if (activeEndpoint !== "primary" && activeEndpoint !== "lan") {
        throw new Error("Calibre active endpoint must be 'primary' or 'lan'.");
      }
      const cleanPrimary = primaryUrl.trim();
      const cleanLan = lanUrl.trim();
      if (cleanPrimary && !normalizeSafeHttpUrl(cleanPrimary)) {
        throw new Error(
          "Only http:// and https:// URLs without embedded credentials are allowed.",
        );
      }
      if (cleanLan && !normalizeSafeHttpUrl(cleanLan)) {
        throw new Error(
          "Only http:// and https:// URLs without embedded credentials are allowed.",
        );
      }
      const clearingAll = !cleanPrimary && !cleanLan;
      if (!clearingAll) {
        const activeUrl = activeEndpoint === "primary" ? cleanPrimary : cleanLan;
        if (!activeUrl) {
          throw new Error("The selected active Calibre-Web endpoint URL cannot be empty.");
        }
      }
      previewCalibreConfig = {
        primaryUrl: cleanPrimary,
        lanUrl: cleanLan,
        activeEndpoint,
      };
      return { ...previewCalibreConfig };
    },

    async libraryExportDossierFile() {
      throw new Error("Exporting dossier files to a local folder requires the desktop app.");
    },

    async calibreBrowserOpen(url) {
      const canonical = normalizeSafeHttpUrl(url);
      if (!canonical) {
        throw new Error(
          "Only http:// and https:// URLs without embedded credentials are allowed.",
        );
      }
      if (typeof window !== "undefined") {
        window.open(canonical, "_blank", "noopener,noreferrer");
      }
      return "external";
    },
    async calibreBrowserNav() {},
    async calibreBrowserBounds() {},
    async calibreBrowserSetVisible() {},
    async calibreBrowserPark() {},
    async calibreBrowserClose() {},

    async listMasteryItems(limit) {
      const cap = limit ?? 500;
      return masteryItems.slice(0, cap).map((item) => ({ ...item }));
    },

    async listDueMasteryItems(nowIso, limit) {
      const cap = limit ?? 100;
      const nowMs = Date.parse(nowIso);
      if (Number.isNaN(nowMs)) {
        throw new Error("Timestamp must be valid RFC 3339.");
      }
      return masteryItems
        .filter((item) => Date.parse(item.dueAt) <= nowMs)
        .sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt))
        .slice(0, cap)
        .map((item) => ({ ...item }));
    },

    async upsertMasteryItem(input) {
      const title = input.title.trim();
      const prompt = input.prompt.trim();
      if (!title || title.length > 240) {
        throw new Error("Mastery title must be 1..=240 chars.");
      }
      if (!prompt || prompt.length > 4000) {
        throw new Error("Mastery prompt must be 1..=4000 chars.");
      }
      const referenceAnswer = (input.referenceAnswer ?? "").slice(0, 8000);
      const sourceRef = (input.sourceRef ?? "").trim();
      const rung = input.rung ?? 1;
      if (rung < 1 || rung > 4) {
        throw new Error("Mastery rung must be 1..=4.");
      }
      const nowIso = new Date().toISOString();
      if (input.id !== undefined && input.id !== null) {
        const idx = masteryItems.findIndex((item) => item.id === input.id);
        if (idx >= 0) {
          const prev = masteryItems[idx];
          if (prev) {
            const updated: MasteryItem = {
              ...prev,
              title,
              prompt,
              referenceAnswer,
              sourceRef,
              rung,
              updatedAt: nowIso,
            };
            masteryItems = masteryItems.map((item, i) => (i === idx ? updated : item));
            return { ...updated };
          }
        }
      }
      const created: MasteryItem = {
        id: nextMasteryId,
        title,
        prompt,
        referenceAnswer,
        sourceRef,
        rung,
        stability: 1.0,
        difficulty: 5.0,
        reps: 0,
        lapses: 0,
        dueAt: nowIso,
        lastReviewedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      nextMasteryId += 1;
      masteryItems = [created, ...masteryItems];
      return { ...created };
    },

    async recordMasteryReview(id, rating, advanceRung, nowIso) {
      const nowMs = Date.parse(nowIso);
      if (Number.isNaN(nowMs)) {
        throw new Error("Timestamp must be valid RFC 3339.");
      }
      const existing = masteryItems.find((item) => item.id === id);
      if (!existing) {
        throw new Error(`No mastery item with id ${id}`);
      }
      let { reps, lapses, stability, difficulty, rung } = existing;
      let intervalDays = 1;
      if (rating === 1) {
        lapses += 1;
        reps = 0;
        stability = Math.max(stability * 0.5, 0.5);
        difficulty = Math.min(difficulty + 1.0, 10.0);
        intervalDays = 1;
      } else if (rating === 2) {
        reps += 1;
        stability = Math.min(Math.max(stability * 1.2, 1.0), 36500.0);
        difficulty = Math.min(difficulty + 0.3, 10.0);
        intervalDays = Math.max(Math.round(stability), 1);
      } else if (rating === 3) {
        reps += 1;
        stability = reps === 1 ? 2.0 : Math.min(Math.max(stability * 2.1, 1.0), 36500.0);
        difficulty = Math.max(difficulty - 0.1, 1.0);
        intervalDays = Math.max(Math.round(stability), 1);
      } else {
        reps += 1;
        stability = reps === 1 ? 4.0 : Math.min(Math.max(stability * 2.8, 1.0), 36500.0);
        difficulty = Math.max(difficulty - 0.5, 1.0);
        intervalDays = Math.max(Math.round(stability), 2);
      }
      if (advanceRung && (rating === 3 || rating === 4) && rung < 4) {
        rung += 1;
      }
      const dueAt = new Date(nowMs + intervalDays * 86_400_000).toISOString();
      const updated: MasteryItem = {
        ...existing,
        reps,
        lapses,
        stability,
        difficulty,
        rung,
        dueAt,
        lastReviewedAt: nowIso,
        updatedAt: nowIso,
      };
      masteryItems = masteryItems.map((item) => (item.id === id ? updated : item));
      return { ...updated };
    },

    async deleteMasteryItem(id) {
      masteryItems = masteryItems.filter((item) => item.id !== id);
    },
  };
}
