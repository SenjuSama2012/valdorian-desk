import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, FileText, FolderOutput, X } from "lucide-react";
import { useNavigate } from "react-router";
import { useDeskToast } from "@/components/ui/toast";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import {
  useDesk,
  errorMessage,
  type BookAdlerState,
  type ReaderBook,
  type ReaderHighlight,
  type ReaderNote,
} from "../desk";
import { FactionCorners, hasFactionSkin } from "../faction/FactionSeam";
import { useLook } from "../look";
import {
  compileBookDossierJson,
  compileBookDossierMarkdown,
  DEFAULT_EXPORT_SECTIONS,
  type ExportSections,
} from "./libraryModel";

type ExportDossierModalProps = {
  open: boolean;
  book: ReaderBook;
  adler: BookAdlerState;
  notes: ReadonlyArray<ReaderNote>;
  highlights: ReadonlyArray<ReaderHighlight>;
  onClose: () => void;
};

export function ExportDossierModal({
  open,
  book,
  adler,
  notes,
  highlights,
  onClose,
}: ExportDossierModalProps) {
  const desk = useDesk();
  const { paint } = useLook();
  const hasSkin = hasFactionSkin(paint);
  const navigate = useNavigate();
  const { pushToast } = useDeskToast();

  const [sections, setSections] = useState<ExportSections>(DEFAULT_EXPORT_SECTIONS);
  const [overwrite, setOverwrite] = useState(false);
  const [busy, setBusy] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useDismissLayer("library-export-modal", DISMISS_PRIORITY.blockingModal, open, onClose, {
    occludesWebview: true,
  });

  useEffect(() => {
    if (!open) {
      return;
    }
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();
    return () => {
      const target = returnFocusRef.current;
      returnFocusRef.current = null;
      if (target && target.isConnected) {
        target.focus();
      }
    };
  }, [open]);

  const compiledMarkdown = useMemo(
    () => compileBookDossierMarkdown(book, adler, notes, highlights, sections),
    [book, adler, notes, highlights, sections],
  );

  if (!open) return null;

  const wordCount = compiledMarkdown.trim().split(/\s+/).filter(Boolean).length;

  async function handleSendToLyceum() {
    setBusy(true);
    try {
      const created = await desk.saveDraftMeta(
        null,
        `${book.title} — Reading Dossier`,
        compiledMarkdown,
        "Library Dossiers",
        ["library", adler.adlerLevel],
      );
      pushToast(`Sent "${book.title}" dossier to Lyceum.`, "success");
      onClose();
      void navigate(`/lyceum?draft=${created.id}`);
    } catch (err: unknown) {
      pushToast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleExportToFolder() {
    if (!desk.isDesktop) {
      pushToast("Exporting to a local folder requires the desktop app.", "info");
      return;
    }
    setBusy(true);
    try {
      const picked = await desk.pickDirectory({
        title: "Choose export folder (outside Obsidian vaults)",
      });
      if (!picked) {
        return;
      }
      const jsonPayload = sections.includeJson
        ? compileBookDossierJson(book, adler, notes, highlights)
        : null;
      const result = await desk.libraryExportDossierFile(
        picked,
        book.title || "book-dossier",
        compiledMarkdown,
        jsonPayload,
        overwrite,
      );
      pushToast(
        result.jsonPath
          ? `Exported Markdown + JSON dossier (${result.bytesWritten} bytes).`
          : `Exported Markdown dossier to ${result.markdownPath}.`,
        "success",
      );
      onClose();
    } catch (err: unknown) {
      pushToast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  const toggle = (key: keyof ExportSections) =>
    setSections((prev) => ({ ...prev, [key]: !prev[key] }));

  const modal = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Export Book Dossier"
        className={`relative flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-border bg-card shadow-2xl ${
          hasSkin ? "faction-framed" : ""
        }`}
      >
        <FactionCorners paint={paint} />
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-5 pt-5 pb-3">
          <div>
            <h2 className="text-base font-semibold text-foreground">Export Book Dossier</h2>
            <p className="text-xs text-muted-foreground">
              Choose exactly what to include. Never auto-dumps into your Obsidian vault.
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            aria-label="Close export modal"
            onClick={onClose}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <div className="grid grid-cols-2 gap-2 text-xs">
          {(
            [
              { key: "xray", label: "Book X-Ray (Inspectional)" },
              { key: "fourQuestions", label: "Adler Four Questions" },
              { key: "terms", label: `Terms Glossary (${adler.terms.length})` },
              { key: "arguments", label: `Arguments (${adler.arguments.length})` },
              { key: "quotes", label: `Quotes & Highlights (${highlights.length})` },
              { key: "notes", label: `Reading Notes (${notes.length})` },
              { key: "returnPins", label: `Return Pins (${adler.returnPins.length})` },
              { key: "includeJson", label: "Include First-Principles JSON" },
            ] as const
          ).map((item) => (
            <label
              key={item.key}
              className="flex cursor-pointer items-center gap-2 rounded border border-border bg-background/60 px-2.5 py-2 hover:bg-accent/40"
            >
              <input
                type="checkbox"
                checked={sections[item.key]}
                onChange={() => toggle(item.key)}
                className="h-3.5 w-3.5 accent-primary"
              />
              <span className="truncate">{item.label}</span>
            </label>
          ))}
        </div>

        <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
          <span>Preview size: ~{wordCount} words</span>
          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={overwrite}
              onChange={(e) => setOverwrite(e.currentTarget.checked)}
              className="h-3.5 w-3.5 accent-primary"
            />
            <span>Overwrite existing file</span>
          </label>
        </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-3.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSendToLyceum()}
            className="inline-flex items-center gap-1.5 rounded border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent disabled:opacity-50"
          >
            <FileText size={13} aria-hidden="true" />
            Send to Lyceum Draft
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleExportToFolder()}
            className="inline-flex items-center gap-1.5 rounded bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {sections.includeJson ? (
              <Download size={13} aria-hidden="true" />
            ) : (
              <FolderOutput size={13} aria-hidden="true" />
            )}
            Export to Chosen Folder
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
}
