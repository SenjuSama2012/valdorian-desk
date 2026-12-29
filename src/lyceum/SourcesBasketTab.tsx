import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  BookMarked,
  Check,
  Copy,
  Download,
  ExternalLink,
  Pencil,
  Quote,
  Trash2,
  X,
} from "lucide-react";
import { useDeskToast } from "@/components/ui/toast";
import {
  errorMessage,
  useDesk,
  type LyceumResearchItem,
  type LyceumResearchItemKind,
} from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import {
  deriveCitationKey,
  formatBibliography,
  formatReferenceLine,
  type CitationStyle,
} from "./citations";

export type SourcesBasketTabProps = {
  docKind: "draft" | "vault";
  docRef: string;
  readOnly: boolean;
  onInsertQuote: (quoteMarkdown: string) => void;
  onInsertFootnote: (key: string, referenceLine: string) => void;
  refreshNonce?: number;
};

const KIND_META: Readonly<Record<LyceumResearchItemKind, { label: string; badgeClass: string }>> = {
  clipping: {
    label: "Clipping",
    badgeClass: "border-primary/40 bg-primary/10 text-foreground",
  },
  takeaway: {
    label: "Takeaway",
    badgeClass: "border-accent-foreground/30 bg-accent text-accent-foreground",
  },
  citation: {
    label: "Citation",
    badgeClass: "border-border bg-muted text-foreground",
  },
};

function SourceNoteEditor({
  item,
  onSave,
  onCancel,
}: {
  item: LyceumResearchItem;
  onSave: (title: string, excerpt: string, note: string, author: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(item.title);
  const [author, setAuthor] = useState(item.author);
  const [excerpt, setExcerpt] = useState(item.excerpt);
  const [note, setNote] = useState(item.note);
  const [saving, setSaving] = useState(false);

  return (
    <form
      className="space-y-1.5 rounded border border-primary/40 bg-background p-2"
      onSubmit={(e) => {
        e.preventDefault();
        setSaving(true);
        void onSave(title.trim() || item.title, excerpt, note, author).finally(() =>
          setSaving(false),
        );
      }}
    >
      <input
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Title"
        maxLength={300}
        className="w-full rounded border border-border bg-card px-1.5 py-1 text-[11px]"
      />
      <input
        type="text"
        value={author}
        onChange={(e) => setAuthor(e.target.value)}
        placeholder="Author (optional)"
        maxLength={300}
        className="w-full rounded border border-border bg-card px-1.5 py-1 text-[11px]"
      />
      <textarea
        rows={2}
        value={excerpt}
        onChange={(e) => setExcerpt(e.target.value)}
        placeholder="Excerpt"
        className="w-full rounded border border-border bg-card px-1.5 py-1 text-[11px]"
      />
      <textarea
        rows={2}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Your note"
        className="w-full rounded border border-border bg-card px-1.5 py-1 text-[11px]"
      />
      <div className="flex items-center justify-end gap-1">
        <button
          type="button"
          onClick={onCancel}
          className="rounded border border-border px-2 py-0.5 text-[10px] hover:bg-accent"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1 rounded bg-primary px-2 py-0.5 text-[10px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
        >
          <Check size={10} aria-hidden="true" />
          Save
        </button>
      </div>
    </form>
  );
}

export function SourcesBasketTab({
  docKind,
  docRef,
  readOnly,
  onInsertQuote,
  onInsertFootnote,
  refreshNonce = 0,
}: SourcesBasketTabProps) {
  const desk = useDesk();
  const { pushToast } = useDeskToast();
  const [items, setItems] = useState<LyceumResearchItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportStyle, setExportStyle] = useState<CitationStyle>("bibtex");

  const loadItems = useCallback(async () => {
    if (!docRef) {
      setItems([]);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const next = await desk.listLyceumResearchItems(docKind, docRef);
      setItems(next);
    } catch (err: unknown) {
      setLoadError(sanitizeDiagnosticsText(errorMessage(err)));
    } finally {
      setLoading(false);
    }
  }, [desk, docKind, docRef]);

  useEffect(() => {
    void loadItems();
  }, [loadItems, refreshNonce]);

  useEffect(() => {
    const unsubStore = desk.subscribe("store-changed", (note) => {
      if (!note || note.domain === "lyceum" || note.domain === "lyceum_research_items") {
        void loadItems();
      }
    });
    const unsubSync = desk.subscribe("sync-updated", () => {
      void loadItems();
    });
    return () => {
      unsubStore();
      unsubSync();
    };
  }, [desk, loadItems]);

  useDismissLayer(
    "lyceum-bib-export-modal",
    DISMISS_PRIORITY.blockingModal,
    exportOpen,
    () => setExportOpen(false),
    { occludesWebview: true },
  );

  async function handleSaveEdit(
    item: LyceumResearchItem,
    title: string,
    excerpt: string,
    note: string,
    author: string,
  ) {
    try {
      await desk.updateLyceumResearchItem(
        item.id,
        title,
        excerpt,
        note,
        author,
        item.url,
        item.source_meta,
      );
      setEditingId(null);
      await loadItems();
      pushToast("Source updated.", "success");
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    }
  }

  async function handleDelete(item: LyceumResearchItem) {
    try {
      await desk.deleteLyceumResearchItem(item.id);
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      pushToast(`Removed "${item.title}".`, "info", {
        actionLabel: "Undo",
        onAction: () => {
          void desk
            .addLyceumResearchItem({
              doc_kind: item.doc_kind,
              doc_ref: item.doc_ref,
              item_kind: item.item_kind,
              title: item.title,
              url: item.url,
              excerpt: item.excerpt,
              note: item.note,
              author: item.author,
              source_meta: item.source_meta,
            })
            .then(() => void loadItems())
            .catch((err: unknown) => pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error"));
        },
      });
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    }
  }

  const bibliographyOutput = formatBibliography(items, exportStyle);

  async function handleSaveBibFile() {
    if (!bibliographyOutput) return;
    try {
      if (desk.isDesktop) {
        const ext = exportStyle === "bibtex" ? "bib" : "txt";
        const path = await desk.saveFile({
          title: exportStyle === "bibtex" ? "Save BibTeX File" : "Save Bibliography",
          defaultPath: `references.${ext}`,
          filters: [
            exportStyle === "bibtex"
              ? { name: "BibTeX", extensions: ["bib"] }
              : { name: "Text", extensions: ["txt", "md"] },
          ],
        });
        if (!path) return;
        await desk.exportDraftMarkdown(path, bibliographyOutput);
        pushToast("Bibliography saved.", "success");
      } else {
        await navigator.clipboard?.writeText(bibliographyOutput);
        pushToast("Copied bibliography to clipboard.", "success");
      }
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    }
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-1">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Sources Basket ({items.length})
        </span>
        <button
          type="button"
          disabled={items.length === 0}
          onClick={() => setExportOpen(true)}
          className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium hover:bg-accent disabled:opacity-40"
        >
          <BookMarked size={10} aria-hidden="true" />
          Export
        </button>
      </div>

      {loadError ? (
        <div className="rounded border border-destructive/40 bg-destructive/10 p-2 text-[11px] text-destructive">
          <p>{loadError}</p>
          <button
            type="button"
            onClick={() => void loadItems()}
            className="mt-1 underline"
          >
            Retry
          </button>
        </div>
      ) : null}

      {loading && items.length === 0 ? (
        <p className="text-muted-foreground">Loading sources…</p>
      ) : items.length === 0 ? (
        <p className="text-muted-foreground">
          No sources pinned yet. Clip from the Research Browser, pin a Hermes takeaway, or insert a citation with <code className="rounded bg-muted px-1">/cite</code>.
        </p>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => {
            const meta = KIND_META[item.item_kind];
            const isEditing = editingId === item.id;
            const key = deriveCitationKey(item);
            const refLine = formatReferenceLine(item, "apa");
            return (
              <li
                key={item.id}
                className="space-y-1.5 rounded border border-border/70 bg-background/60 p-2"
              >
                {isEditing ? (
                  <SourceNoteEditor
                    item={item}
                    onCancel={() => setEditingId(null)}
                    onSave={(title, excerpt, note, author) =>
                      handleSaveEdit(item, title, excerpt, note, author)
                    }
                  />
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1">
                          <span
                            className={`rounded border px-1 py-0 text-[9px] font-semibold uppercase ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                          <span className="truncate font-medium text-foreground">{item.title}</span>
                        </div>
                        {item.author ? (
                          <div className="truncate text-[10px] text-muted-foreground">
                            {item.author}
                          </div>
                        ) : null}
                      </div>
                      {item.url ? (
                        <button
                          type="button"
                          title={item.url}
                          aria-label={`Open ${item.title}`}
                          onClick={() => void desk.openExternalUrl(item.url ?? "")}
                          className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                        >
                          <ExternalLink size={10} aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>

                    {item.excerpt ? (
                      <blockquote className="line-clamp-3 border-l-2 border-primary/40 pl-2 text-[11px] italic text-muted-foreground">
                        {item.excerpt}
                      </blockquote>
                    ) : null}
                    {item.note ? (
                      <p className="line-clamp-3 text-[11px] text-foreground/90">{item.note}</p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => {
                          const quoteText = item.excerpt.trim() || item.note.trim() || item.title;
                          const lines = quoteText
                            .split(/\r?\n/)
                            .map((line) => `> ${line}`)
                            .join("\n");
                          onInsertQuote(`${lines}\n> — ${item.title} [^${key}]\n`);
                          onInsertFootnote(key, refLine);
                        }}
                        className="inline-flex items-center gap-0.5 rounded border border-border px-1.5 py-0.5 text-[10px] hover:bg-accent disabled:opacity-40"
                      >
                        <Quote size={9} aria-hidden="true" />
                        Quote
                      </button>
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => onInsertFootnote(key, refLine)}
                        className="rounded border border-border px-1.5 py-0.5 text-[10px] hover:bg-accent disabled:opacity-40"
                      >
                        [^{key}]
                      </button>
                      <button
                        type="button"
                        aria-label={`Edit ${item.title}`}
                        onClick={() => setEditingId(item.id)}
                        className="rounded border border-border p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                      >
                        <Pencil size={10} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${item.title}`}
                        onClick={() => void handleDelete(item)}
                        className="rounded border border-border p-0.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 size={10} aria-hidden="true" />
                      </button>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {exportOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
              onClick={(e) => {
                if (e.target === e.currentTarget) setExportOpen(false);
              }}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Export Bibliography"
                className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-[var(--desk-radius)] border border-border bg-card p-4 text-xs shadow-2xl"
              >
                <div className="mb-3 flex items-center justify-between border-b border-border pb-2">
                  <h2 className="text-sm font-semibold text-foreground">Export Bibliography</h2>
                  <button
                    type="button"
                    aria-label="Close export modal"
                    onClick={() => setExportOpen(false)}
                    className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>

                <div className="mb-2 flex items-center gap-1" role="tablist">
                  {(
                    [
                      { id: "bibtex", label: "BibTeX (.bib)" },
                      { id: "apa", label: "APA" },
                      { id: "mla", label: "MLA" },
                      { id: "chicago", label: "Chicago" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="tab"
                      aria-selected={exportStyle === opt.id}
                      onClick={() => setExportStyle(opt.id)}
                      className={`rounded border px-2 py-1 text-[11px] font-medium ${
                        exportStyle === opt.id
                          ? "border-primary bg-primary/10 text-foreground"
                          : "border-border bg-background text-muted-foreground hover:bg-accent"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <pre className="min-h-[180px] flex-1 overflow-auto rounded border border-border bg-background p-2.5 font-mono text-[11px] leading-relaxed text-foreground select-text">
                  {bibliographyOutput}
                </pre>

                <div className="mt-3 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard
                        ?.writeText(bibliographyOutput)
                        .then(() => pushToast("Copied bibliography.", "success"))
                        .catch(() => pushToast("Clipboard unavailable.", "error"));
                    }}
                    className="inline-flex items-center gap-1 rounded border border-border bg-background px-2.5 py-1.5 text-[11px] font-medium hover:bg-accent"
                  >
                    <Copy size={12} aria-hidden="true" />
                    Copy
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveBibFile()}
                    className="inline-flex items-center gap-1 rounded bg-primary px-2.5 py-1.5 text-[11px] font-medium text-primary-foreground hover:opacity-90"
                  >
                    <Download size={12} aria-hidden="true" />
                    {exportStyle === "bibtex" ? "Save .bib" : "Save file"}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
