import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Eye,
  FolderSearch,
  ListTree,
  Minus,
  Plus,
  Quote,
  Sparkles,
  Tag,
  X,
} from "lucide-react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { useDesk, errorMessage, normalizeSafeHttpUrl, type ReaderBook } from "../desk";
import { setPdfTwoPageSpread, useRoomUiSelector } from "../desk/roomUiState";
import { DISMISS_PRIORITY, useDismissLayer, useHasBlockingModal } from "../hooks/use-global-shortcuts";
import { isEditableKeyboardEvent } from "../home/homeModel";
import { Markdown } from "../markdown";
import { parseMarkdownBlocks } from "../markdown/parser";
import { extractCoverFromBlobUrl, resizeCanvasToCoverDataUrl } from "./coverUtils";
import type { LibraryAgentRole } from "./libraryAgents";
import { flattenPdfOutline, type PdfOutlineEntry } from "./pdfOutlineUtils";

const MAX_MD_RENDER_BYTES = 5 * 1024 * 1024;
const MAX_BACK_STACK = 20;
const EPUB_TYPOGRAPHY_STORAGE_KEY = "valdorian.library.epubTypography.v1";

export type EpubLineHeight = "compact" | "normal" | "relaxed";
export type EpubPageMargin = "narrow" | "medium" | "wide";

const LINE_HEIGHT_VALUES: Record<EpubLineHeight, number> = {
  compact: 1.45,
  normal: 1.7,
  relaxed: 2.0,
};

const PAGE_MARGIN_VALUES: Record<EpubPageMargin, string> = {
  narrow: "16px",
  medium: "36px",
  wide: "64px",
};

function loadEpubTypographyPrefs(): { lineHeight: EpubLineHeight; margin: EpubPageMargin } {
  const defaults: { lineHeight: EpubLineHeight; margin: EpubPageMargin } = {
    lineHeight: "normal",
    margin: "medium",
  };
  if (typeof window === "undefined") return defaults;
  try {
    const raw = window.localStorage.getItem(EPUB_TYPOGRAPHY_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return defaults;
    const lh = "lineHeight" in parsed ? parsed.lineHeight : undefined;
    const mg = "margin" in parsed ? parsed.margin : undefined;
    const lineHeight: EpubLineHeight =
      lh === "compact" || lh === "normal" || lh === "relaxed" ? lh : defaults.lineHeight;
    const margin: EpubPageMargin =
      mg === "narrow" || mg === "medium" || mg === "wide" ? mg : defaults.margin;
    return { lineHeight, margin };
  } catch {
    return defaults;
  }
}

function saveEpubTypographyPrefs(prefs: { lineHeight: EpubLineHeight; margin: EpubPageMargin }): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(EPUB_TYPOGRAPHY_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / private-mode errors
  }
}

function normalizeTocHref(href: string): string {
  const withoutFragment = href.split("#")[0] ?? "";
  return withoutFragment.replace(/^\.?\//, "").trim();
}

export type ReaderSelectionCapture = {
  text: string;
  location: string;
};

type PaperTheme = "auto" | "sepia" | "dark";
type FontFamily = "serif" | "sans";

type TocEntry = {
  label: string;
  href: string;
};

type PdfTextSpan = {
  id: string;
  str: string;
  left: number;
  top: number;
  fontSize: number;
};

type LocalBookViewerProps = {
  book: ReaderBook;
  initialLocation: string;
  hasCover: boolean;
  jumpToLocation: { location: string; nonce: number } | null;
  highlightLocations: ReadonlyArray<string>;
  onPositionChange: (location: string, percent: number) => void;
  onCoverExtracted: (dataUrl: string) => void;
  onCaptureQuote: (capture: ReaderSelectionCapture) => void;
  onCaptureTerm: (capture: ReaderSelectionCapture) => void;
  onAskAgent: (role: LibraryAgentRole, capture: ReaderSelectionCapture) => void;
  studyCoachLabel: string;
  researchLabel: string;
  onRelocate: () => void;
};

function FloatingSelectionBar({
  selection,
  studyCoachLabel,
  researchLabel,
  onSaveQuote,
  onMarkTerm,
  onAskStudyCoach,
  onAskResearch,
  onClear,
}: {
  selection: ReaderSelectionCapture;
  studyCoachLabel: string;
  researchLabel: string;
  onSaveQuote: () => void;
  onMarkTerm: () => void;
  onAskStudyCoach: () => void;
  onAskResearch: () => void;
  onClear: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/50 bg-card px-3 py-1.5 text-xs shadow-md">
      <span className="max-w-xs truncate text-muted-foreground">
        “{selection.text}”
      </span>
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={onSaveQuote}
          className="inline-flex items-center gap-1 rounded bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90"
        >
          <Quote size={11} aria-hidden="true" />
          Save Quote
        </button>
        <button
          type="button"
          onClick={onMarkTerm}
          className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] hover:bg-accent"
        >
          <Tag size={11} aria-hidden="true" />
          Mark Term
        </button>
        <button
          type="button"
          onClick={onAskStudyCoach}
          className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] hover:bg-accent"
        >
          <Sparkles size={11} aria-hidden="true" />
          Ask {studyCoachLabel}
        </button>
        <button
          type="button"
          onClick={onAskResearch}
          className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] hover:bg-accent"
        >
          <BookOpen size={11} aria-hidden="true" />
          Ask {researchLabel}
        </button>
        <button
          type="button"
          aria-label="Clear selection"
          onClick={onClear}
          className="rounded p-1 text-muted-foreground hover:bg-accent"
        >
          <X size={12} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

function parsePageLocation(loc: string): number | null {
  const m = /^page:(\d+)$/i.exec(loc.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isInteger(n) && n >= 1 ? n : null;
}

const PDF_SPREAD_GAP_PX = 16;

async function cancelAndAwaitRenderTasks(
  leftRef: { current: RenderTask | null },
  rightRef: { current: RenderTask | null },
): Promise<void> {
  const tasks: RenderTask[] = [];
  if (leftRef.current) {
    tasks.push(leftRef.current);
    leftRef.current = null;
  }
  if (rightRef.current) {
    tasks.push(rightRef.current);
    rightRef.current = null;
  }
  for (const task of tasks) {
    try {
      task.cancel();
    } catch {
      // Ignore cancel errors on already-settled render tasks
    }
  }
  if (tasks.length > 0) {
    await Promise.allSettled(tasks.map((task) => task.promise));
  }
}

async function renderPdfPageToCanvas(
  doc: PDFDocumentProxy,
  targetPage: number,
  scale: number,
  canvas: HTMLCanvasElement,
  taskRef: { current: RenderTask | null },
  isCancelled: () => boolean,
): Promise<{ width: number; height: number; spans: PdfTextSpan[] } | null> {
  const page = await doc.getPage(targetPage);
  if (isCancelled()) return null;
  const viewport = page.getViewport({ scale });
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const ctx = canvas.getContext("2d");
  if (!ctx || isCancelled()) return null;

  const task = page.render({ canvas, canvasContext: ctx, viewport });
  taskRef.current = task;
  try {
    await task.promise;
  } finally {
    if (taskRef.current === task) {
      taskRef.current = null;
    }
  }
  if (isCancelled()) return null;

  // Build selectable text overlay via React text nodes (never innerHTML)
  const content = await page.getTextContent();
  if (isCancelled()) return null;
  const spans: PdfTextSpan[] = [];
  let idx = 0;
  for (const item of content.items) {
    if (
      "str" in item &&
      typeof item.str === "string" &&
      item.str.length > 0 &&
      "transform" in item
    ) {
      const tr = item.transform;
      if (Array.isArray(tr) && tr.length >= 6) {
        const x = typeof tr[4] === "number" ? tr[4] * viewport.scale : 0;
        const yRaw = typeof tr[5] === "number" ? tr[5] * viewport.scale : 0;
        const fontRaw = typeof tr[0] === "number" ? Math.abs(tr[0]) * viewport.scale : 12;
        const fontSize = Math.max(8, Math.min(48, fontRaw));
        const top = Math.max(
          0,
          Math.min(viewport.height - fontSize, viewport.height - yRaw - fontSize),
        );
        const left = Math.max(0, Math.min(viewport.width, x));
        spans.push({ id: `${targetPage}-${idx}`, str: item.str, left, top, fontSize });
        idx += 1;
      }
    }
  }
  return { width: viewport.width, height: viewport.height, spans };
}

function PdfViewer({
  bytes,
  initialLocation,
  hasCover,
  jumpToLocation,
  onPositionChange,
  onCoverExtracted,
  onCaptureQuote,
  onCaptureTerm,
  onAskAgent,
  studyCoachLabel,
  researchLabel,
}: {
  bytes: Uint8Array;
  initialLocation: string;
  hasCover: boolean;
  jumpToLocation: { location: string; nonce: number } | null;
  onPositionChange: (location: string, percent: number) => void;
  onCoverExtracted: (dataUrl: string) => void;
  onCaptureQuote: (capture: ReaderSelectionCapture) => void;
  onCaptureTerm: (capture: ReaderSelectionCapture) => void;
  onAskAgent: (role: LibraryAgentRole, capture: ReaderSelectionCapture) => void;
  studyCoachLabel: string;
  researchLabel: string;
}) {
  const pdfTwoPageSpread = useRoomUiSelector((s) => s.pdfTwoPageSpread);
  const ultrawideStudio = useRoomUiSelector((s) => s.ultrawideStudio);
  const hasBlockingModal = useHasBlockingModal();
  const effectiveSpread =
    pdfTwoPageSpread !== null ? pdfTwoPageSpread : ultrawideStudio;

  const leftCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rightCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const docRef = useRef<PDFDocumentProxy | null>(null);
  const leftRenderTaskRef = useRef<RenderTask | null>(null);
  const rightRenderTaskRef = useRef<RenderTask | null>(null);

  const [docReady, setDocReady] = useState(0);
  const [page1Width, setPage1Width] = useState(0);
  const [fitWidth, setFitWidth] = useState(false);
  const [pageNum, setPageNum] = useState<number>(() => parsePageLocation(initialLocation) ?? 1);
  const pageNumRef = useRef(pageNum);
  pageNumRef.current = pageNum;
  const [pageInput, setPageInput] = useState<string>(() =>
    String(parsePageLocation(initialLocation) ?? 1),
  );
  const [pageCount, setPageCount] = useState(0);
  const [scale, setScale] = useState<number>(1.25);
  const [leftCanvasSize, setLeftCanvasSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [rightCanvasSize, setRightCanvasSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [leftTextSpans, setLeftTextSpans] = useState<PdfTextSpan[]>([]);
  const [rightTextSpans, setRightTextSpans] = useState<PdfTextSpan[]>([]);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [outlineLoading, setOutlineLoading] = useState(false);
  const [outlineEntries, setOutlineEntries] = useState<PdfOutlineEntry[]>([]);
  const [selection, setSelection] = useState<ReaderSelectionCapture | null>(null);
  const [error, setError] = useState<string | null>(null);

  const closeOutline = useCallback(() => setOutlineOpen(false), []);
  useDismissLayer("pdf-outline-drawer", DISMISS_PRIORITY.boardOverlay, outlineOpen, closeOutline);

  const showRightPage = effectiveSpread && pageCount > 0 && pageNum + 1 <= pageCount;
  const stepSize = effectiveSpread ? 2 : 1;
  const nextDisabled =
    pageCount > 0 && (effectiveSpread ? pageNum + 1 >= pageCount : pageNum >= pageCount);

  // Cache PDFDocumentProxy per bytes buffer
  useEffect(() => {
    let cancelled = false;
    let activeTask: { destroy: () => Promise<void>; promise: Promise<PDFDocumentProxy> } | null =
      null;
    setError(null);
    setOutlineEntries([]);
    setOutlineLoading(false);

    async function loadDoc() {
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          "pdfjs-dist/build/pdf.worker.min.mjs",
          import.meta.url,
        ).toString();
        const task = pdfjs.getDocument({ data: bytes.slice() });
        activeTask = task;
        const doc = await task.promise;
        if (cancelled) {
          await task.destroy();
          return;
        }
        docRef.current = doc;
        setPageCount(doc.numPages);
        try {
          const p1 = await doc.getPage(1);
          if (!cancelled) {
            setPage1Width(p1.getViewport({ scale: 1 }).width);
          }
        } catch {
          // Non-fatal; Fit Width will wait until page width is available
        }
        if (!cancelled) {
          setDocReady((v) => v + 1);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(errorMessage(err));
        }
      }
    }

    void loadDoc();
    return () => {
      cancelled = true;
      leftRenderTaskRef.current?.cancel();
      rightRenderTaskRef.current?.cancel();
      docRef.current = null;
      if (activeTask) {
        void activeTask.destroy();
      }
    };
  }, [bytes]);

  // Extract bounded, sanitized native PDF outline when document loads
  useEffect(() => {
    const doc = docRef.current;
    if (!doc || docReady === 0) return;
    let cancelled = false;
    setOutlineLoading(true);

    async function loadOutline() {
      const currentDoc = docRef.current;
      if (!currentDoc) {
        if (!cancelled) {
          setOutlineLoading(false);
        }
        return;
      }
      try {
        const rawOutline = await currentDoc.getOutline();
        if (cancelled) return;
        const resolveDestPageIndex = async (dest: unknown): Promise<number | null> => {
          let destArray: unknown = dest;
          if (typeof dest === "string") {
            destArray = await currentDoc.getDestination(dest);
          }
          if (!Array.isArray(destArray) || destArray.length === 0) {
            return null;
          }
          const ref: unknown = destArray[0];
          if (typeof ref === "number" && Number.isInteger(ref)) {
            return ref;
          }
          if (
            typeof ref === "object" &&
            ref !== null &&
            "num" in ref &&
            "gen" in ref &&
            typeof ref.num === "number" &&
            typeof ref.gen === "number"
          ) {
            return await currentDoc.getPageIndex({ num: ref.num, gen: ref.gen });
          }
          return null;
        };
        const entries = await flattenPdfOutline(
          rawOutline,
          resolveDestPageIndex,
          currentDoc.numPages,
        );
        if (!cancelled) {
          setOutlineEntries(entries);
        }
      } catch {
        if (!cancelled) {
          setOutlineEntries([]);
        }
      } finally {
        if (!cancelled) {
          setOutlineLoading(false);
        }
      }
    }

    void loadOutline();
    return () => {
      cancelled = true;
    };
  }, [docReady]);

  // Sticky Fit Width resize observer (spread-aware)
  useEffect(() => {
    if (!fitWidth || page1Width <= 0) return;
    const container = scrollContainerRef.current;
    if (!container) return;
    const recompute = () => {
      const width = container.clientWidth;
      if (width <= 32) return;
      const spreadActive = effectiveSpread && pageCount > 1;
      const targetWidth = spreadActive ? 2 * page1Width + PDF_SPREAD_GAP_PX : page1Width;
      const next = Math.max(0.5, Math.min(3.0, Number(((width - 32) / targetWidth).toFixed(2))));
      setScale(next);
    };
    recompute();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(recompute);
    observer.observe(container);
    return () => observer.disconnect();
  }, [fitWidth, page1Width, effectiveSpread, pageCount]);

  // Jump to requested page location
  useEffect(() => {
    if (!jumpToLocation) return;
    const target = parsePageLocation(jumpToLocation.location);
    if (target !== null) {
      setPageNum(target);
      setPageInput(String(target));
    }
  }, [jumpToLocation]);

  // Render active page (and paired right page in 2-page spread) with two awaited RenderTask refs
  useEffect(() => {
    const doc = docRef.current;
    if (!doc || docReady === 0) return;
    let cancelled = false;
    const isCancelled = () => cancelled;

    async function renderPages() {
      const currentDoc = docRef.current;
      if (!currentDoc) return;
      await cancelAndAwaitRenderTasks(leftRenderTaskRef, rightRenderTaskRef);
      if (cancelled) return;

      try {
        const safePage = Math.max(1, Math.min(pageNum, currentDoc.numPages));
        const leftCanvas = leftCanvasRef.current;
        if (!leftCanvas || cancelled) return;

        const pairPage = effectiveSpread && safePage + 1 <= currentDoc.numPages ? safePage + 1 : null;
        const rightCanvas = pairPage !== null ? rightCanvasRef.current : null;

        const leftPromise = renderPdfPageToCanvas(
          currentDoc,
          safePage,
          scale,
          leftCanvas,
          leftRenderTaskRef,
          isCancelled,
        );
        const rightPromise =
          pairPage !== null && rightCanvas
            ? renderPdfPageToCanvas(
                currentDoc,
                pairPage,
                scale,
                rightCanvas,
                rightRenderTaskRef,
                isCancelled,
              )
            : Promise.resolve(null);

        const [leftResult, rightResult] = await Promise.all([leftPromise, rightPromise]);
        if (cancelled) return;

        if (leftResult) {
          setLeftCanvasSize({ w: leftResult.width, h: leftResult.height });
          setLeftTextSpans(leftResult.spans);
          if (!hasCover && safePage === 1) {
            const thumb = resizeCanvasToCoverDataUrl(leftCanvas);
            if (thumb) {
              onCoverExtracted(thumb);
            }
          }
        }

        if (rightResult) {
          setRightCanvasSize({ w: rightResult.width, h: rightResult.height });
          setRightTextSpans(rightResult.spans);
        } else {
          setRightCanvasSize({ w: 0, h: 0 });
          setRightTextSpans([]);
        }

        const pct = currentDoc.numPages > 0 ? Math.round((safePage / currentDoc.numPages) * 100) : 0;
        onPositionChange(`page:${safePage}`, pct);
      } catch (err: unknown) {
        if (!cancelled) {
          const msg = errorMessage(err);
          if (!msg.toLowerCase().includes("cancel")) {
            setError(msg);
          }
        }
      }
    }

    void renderPages();
    return () => {
      cancelled = true;
      leftRenderTaskRef.current?.cancel();
      rightRenderTaskRef.current?.cancel();
    };
  }, [docReady, pageNum, scale, effectiveSpread, hasCover, onCoverExtracted, onPositionChange]);

  // Keyboard ArrowLeft / ArrowRight paging (spread-aware step)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (hasBlockingModal() || isEditableKeyboardEvent(event)) return;
      if (event.key === "ArrowLeft") {
        const next = Math.max(1, pageNumRef.current - stepSize);
        setPageNum(next);
        setPageInput(String(next));
      } else if (event.key === "ArrowRight") {
        if (
          pageCount > 0 &&
          (effectiveSpread ? pageNumRef.current + 1 >= pageCount : pageNumRef.current >= pageCount)
        ) {
          return;
        }
        const next =
          pageCount > 0 ? Math.min(pageCount, pageNumRef.current + stepSize) : pageNumRef.current + stepSize;
        setPageNum(next);
        setPageInput(String(next));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pageCount, effectiveSpread, stepSize, hasBlockingModal]);

  if (error) {
    return (
      <p className="p-4 text-xs text-destructive" role="alert">
        Could not render PDF: {error}
      </p>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card/60 px-3 py-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-expanded={outlineOpen}
            aria-controls="pdf-outline-drawer"
            onClick={() => setOutlineOpen((open) => !open)}
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] transition-colors ${
              outlineOpen
                ? "border-primary bg-accent font-medium text-foreground"
                : "border-border bg-background hover:bg-accent"
            }`}
          >
            <ListTree size={12} aria-hidden="true" />
            Outline
          </button>
          <button
            type="button"
            aria-label="Previous PDF page"
            className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 hover:bg-accent disabled:opacity-40"
            disabled={pageNum <= 1}
            onClick={() => {
              const next = Math.max(1, pageNum - stepSize);
              setPageNum(next);
              setPageInput(String(next));
            }}
          >
            <ChevronLeft size={13} aria-hidden="true" />
            Prev
          </button>
          <form
            className="inline-flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = Number(pageInput);
              if (Number.isInteger(parsed) && parsed >= 1) {
                const clamped = pageCount > 0 ? Math.min(pageCount, parsed) : parsed;
                setPageNum(clamped);
                setPageInput(String(clamped));
              }
            }}
          >
            <input
              aria-label="Jump to page"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              className="w-12 rounded border border-border bg-background px-1.5 py-0.5 text-center text-xs"
            />
            {showRightPage ? (
              <span className="text-[11px] text-muted-foreground">–{pageNum + 1}</span>
            ) : null}
            <span className="text-muted-foreground">/ {pageCount || "—"}</span>
          </form>
          <button
            type="button"
            aria-label="Next PDF page"
            className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 hover:bg-accent disabled:opacity-40"
            disabled={nextDisabled}
            onClick={() => {
              if (nextDisabled) return;
              const next = pageCount > 0 ? Math.min(pageCount, pageNum + stepSize) : pageNum + stepSize;
              setPageNum(next);
              setPageInput(String(next));
            }}
          >
            Next
            <ChevronRight size={13} aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            aria-pressed={effectiveSpread}
            aria-label={effectiveSpread ? "Switch to 1-Page view" : "Switch to 2-Page spread"}
            onClick={() => setPdfTwoPageSpread(!effectiveSpread)}
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] transition-colors ${
              effectiveSpread
                ? "border-primary bg-accent font-medium text-foreground"
                : "border-border bg-background hover:bg-accent"
            }`}
          >
            <Columns2 size={12} aria-hidden="true" />
            {effectiveSpread ? "2-Page" : "1-Page"}
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => {
              setFitWidth(false);
              setScale((s) => Math.max(0.5, Number((s - 0.15).toFixed(2))));
            }}
            className="rounded border border-border bg-background p-1 hover:bg-accent"
          >
            <Minus size={12} aria-hidden="true" />
          </button>
          <span className="w-11 text-center font-mono text-[11px]">{Math.round(scale * 100)}%</span>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => {
              setFitWidth(false);
              setScale((s) => Math.min(3.0, Number((s + 0.15).toFixed(2))));
            }}
            className="rounded border border-border bg-background p-1 hover:bg-accent"
          >
            <Plus size={12} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-pressed={fitWidth}
            onClick={() => setFitWidth((v) => !v)}
            className={`rounded border px-2 py-0.5 text-[11px] ${
              fitWidth
                ? "border-primary bg-accent font-medium text-foreground"
                : "border-border bg-background hover:bg-accent"
            }`}
          >
            Fit Width
          </button>
        </div>
      </div>

      {selection ? (
        <div className="px-3">
          <FloatingSelectionBar
            selection={selection}
            onSaveQuote={() => {
              onCaptureQuote(selection);
              setSelection(null);
            }}
            onMarkTerm={() => {
              onCaptureTerm(selection);
              setSelection(null);
            }}
            studyCoachLabel={studyCoachLabel}
            researchLabel={researchLabel}
            onAskStudyCoach={() => {
              onAskAgent("study_coach", selection);
              setSelection(null);
            }}
            onAskResearch={() => {
              onAskAgent("research", selection);
              setSelection(null);
            }}
            onClear={() => setSelection(null)}
          />
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {outlineOpen ? (
          <aside
            id="pdf-outline-drawer"
            aria-label="PDF Outline"
            className="flex w-64 shrink-0 flex-col overflow-hidden border-r border-border bg-card/80 text-xs"
          >
            <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
              <span className="font-semibold text-foreground">Outline</span>
              <button
                type="button"
                aria-label="Close PDF outline"
                onClick={closeOutline}
                className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-2">
              {outlineLoading ? (
                <p className="rounded border border-dashed border-border bg-background/50 p-3 text-center text-[11px] text-muted-foreground">
                  Loading table of contents…
                </p>
              ) : outlineEntries.length === 0 ? (
                <p className="rounded border border-dashed border-border bg-background/50 p-3 text-center text-[11px] text-muted-foreground">
                  No table of contents in this PDF
                </p>
              ) : (
                <ul className="space-y-0.5">
                  {outlineEntries.map((entry) => {
                    const isActive =
                      entry.pageNumber === pageNum ||
                      (showRightPage && entry.pageNumber === pageNum + 1);
                    return (
                      <li key={entry.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setPageNum(entry.pageNumber);
                            setPageInput(String(entry.pageNumber));
                          }}
                          style={{ paddingLeft: `${8 + Math.min(entry.depth, 6) * 12}px` }}
                          className={`flex w-full items-center justify-between gap-2 rounded py-1 pr-2 text-left text-[11px] transition-colors ${
                            isActive
                              ? "bg-accent font-medium text-accent-foreground"
                              : "text-foreground hover:bg-accent/60"
                          }`}
                        >
                          <span className="min-w-0 flex-1 truncate">{entry.title}</span>
                          <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                            {entry.pageNumber}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>
        ) : null}

        <div ref={scrollContainerRef} className="min-h-0 flex-1 overflow-auto p-4">
          <div className="mx-auto flex w-fit items-start justify-center gap-4">
            <div
              className="relative shrink-0 overflow-hidden rounded border border-border bg-white shadow-sm"
              style={{
                width: leftCanvasSize.w > 0 ? `${leftCanvasSize.w}px` : "auto",
                height: leftCanvasSize.h > 0 ? `${leftCanvasSize.h}px` : "auto",
              }}
              onMouseUp={(e) => {
                e.stopPropagation();
                const text = window.getSelection()?.toString().trim() ?? "";
                if (text.length > 0) {
                  setSelection({ text, location: `page:${pageNum}` });
                }
              }}
            >
              <canvas ref={leftCanvasRef} className="block" />
              <div className="absolute inset-0 select-text overflow-hidden">
                {leftTextSpans.map((span) => (
                  <span
                    key={span.id}
                    style={{
                      position: "absolute",
                      left: `${span.left}px`,
                      top: `${span.top}px`,
                      fontSize: `${span.fontSize}px`,
                      lineHeight: 1,
                      color: "transparent",
                      whiteSpace: "pre",
                    }}
                  >
                    {span.str}
                  </span>
                ))}
              </div>
            </div>

            {showRightPage ? (
              <div
                className="relative shrink-0 overflow-hidden rounded border border-border bg-white shadow-sm"
                style={{
                  width: rightCanvasSize.w > 0 ? `${rightCanvasSize.w}px` : "auto",
                  height: rightCanvasSize.h > 0 ? `${rightCanvasSize.h}px` : "auto",
                }}
                onMouseUp={(e) => {
                  e.stopPropagation();
                  const text = window.getSelection()?.toString().trim() ?? "";
                  if (text.length > 0) {
                    setSelection({ text, location: `page:${pageNum + 1}` });
                  }
                }}
              >
                <canvas ref={rightCanvasRef} className="block" />
                <div className="absolute inset-0 select-text overflow-hidden">
                  {rightTextSpans.map((span) => (
                    <span
                      key={span.id}
                      style={{
                        position: "absolute",
                        left: `${span.left}px`,
                        top: `${span.top}px`,
                        fontSize: `${span.fontSize}px`,
                        lineHeight: 1,
                        color: "transparent",
                        whiteSpace: "pre",
                      }}
                    >
                      {span.str}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function sanitizeEpubDocument(doc: Document, onExternalLink: (href: string) => void) {
  const blockedSelectors = 'script, meta[http-equiv="refresh" i], base, iframe, object, embed, form';
  for (const el of Array.from(doc.querySelectorAll(blockedSelectors))) {
    el.remove();
  }
  for (const el of Array.from(doc.querySelectorAll("*"))) {
    for (const attr of Array.from(el.attributes)) {
      const lower = attr.name.toLowerCase();
      if (lower.startsWith("on")) {
        el.removeAttribute(attr.name);
        continue;
      }
      if (lower === "href" || lower === "xlink:href" || lower === "src") {
        const cleaned = attr.value.replace(/[\u0000-\u001F\u007F]/g, "").trim();
        if (/^(javascript|vbscript|data):/i.test(cleaned) || cleaned.startsWith("//")) {
          el.removeAttribute(attr.name);
        }
      }
    }
  }
  for (const link of Array.from(doc.querySelectorAll("a[href], area[href]"))) {
    const rawHref = link.getAttribute("href") ?? "";
    const cleaned = rawHref.replace(/[\u0000-\u001F\u007F]/g, "").trim();
    if (cleaned.startsWith("//")) {
      link.removeAttribute("href");
      continue;
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(cleaned)) {
      const canonical = normalizeSafeHttpUrl(cleaned);
      if (!canonical) {
        link.removeAttribute("href");
        continue;
      }
      link.addEventListener("click", (event) => {
        event.preventDefault();
        onExternalLink(canonical);
      });
    }
  }
}

function EpubViewer({
  bytes,
  initialLocation,
  hasCover,
  jumpToLocation,
  highlightLocations,
  onPositionChange,
  onCoverExtracted,
  onCaptureQuote,
  onCaptureTerm,
  onAskAgent,
  studyCoachLabel,
  researchLabel,
}: {
  bytes: Uint8Array;
  initialLocation: string;
  hasCover: boolean;
  jumpToLocation: { location: string; nonce: number } | null;
  highlightLocations: ReadonlyArray<string>;
  onPositionChange: (location: string, percent: number) => void;
  onCoverExtracted: (dataUrl: string) => void;
  onCaptureQuote: (capture: ReaderSelectionCapture) => void;
  onCaptureTerm: (capture: ReaderSelectionCapture) => void;
  onAskAgent: (role: LibraryAgentRole, capture: ReaderSelectionCapture) => void;
  studyCoachLabel: string;
  researchLabel: string;
}) {
  const desk = useDesk();
  const appZoom = useRoomUiSelector((s) => s.appZoom);
  const hasBlockingModal = useHasBlockingModal();
  const hasBlockingModalRef = useRef(hasBlockingModal);
  hasBlockingModalRef.current = hasBlockingModal;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const renditionRef = useRef<{
    prev: () => Promise<void>;
    next: () => Promise<void>;
    display: (target?: string) => Promise<void>;
    spread: (mode: string) => void;
    resize: (width: number, height: number) => void;
    themes: {
      fontSize: (size: string) => void;
      font: (family: string) => void;
      override: (name: string, value: string) => void;
    };
  } | null>(null);
  const lastSizeRef = useRef<{ w: number; h: number; spread: boolean } | null>(null);
  const lastCfiRef = useRef<string>(initialLocation);
  const backStackRef = useRef<string[]>([]);
  const clearIframeSelectionRef = useRef<(() => void) | null>(null);
  const spineResolveRef = useRef<((cfi: string) => string | null) | null>(null);

  const [renditionReady, setRenditionReady] = useState(0);
  const [tocOpen, setTocOpen] = useState(false);
  const [toc, setToc] = useState<TocEntry[]>([]);
  const [fontSize, setFontSize] = useState(17);
  const [fontFamily, setFontFamily] = useState<FontFamily>("serif");
  const [lineHeight, setLineHeight] = useState<EpubLineHeight>(() => loadEpubTypographyPrefs().lineHeight);
  const [pageMargin, setPageMargin] = useState<EpubPageMargin>(() => loadEpubTypographyPrefs().margin);
  const [paper, setPaper] = useState<PaperTheme>("auto");
  const [twoPageSpread, setTwoPageSpread] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [backDepth, setBackDepth] = useState(0);
  const [selection, setSelection] = useState<ReaderSelectionCapture | null>(null);
  const [error, setError] = useState<string | null>(null);

  const clearEpubSelection = useCallback(() => {
    try {
      clearIframeSelectionRef.current?.();
    } catch {
      // Ignore cross-frame selection errors
    }
    clearIframeSelectionRef.current = null;
    const container = hostRef.current;
    if (container) {
      for (const iframe of Array.from(container.querySelectorAll("iframe"))) {
        try {
          iframe.contentWindow?.getSelection()?.removeAllRanges();
        } catch {
          // Ignore detached iframe errors
        }
      }
    }
    setSelection(null);
  }, []);

  const openExternal = useCallback(
    (href: string) => {
      void desk.openExternalUrl(href);
    },
    [desk],
  );

  const pushBackStack = useCallback(() => {
    const cur = lastCfiRef.current;
    if (!cur) return;
    backStackRef.current = [...backStackRef.current.slice(-(MAX_BACK_STACK - 1)), cur];
    setBackDepth(backStackRef.current.length);
  }, []);

  const goBackStack = useCallback(() => {
    const prev = backStackRef.current.pop();
    setBackDepth(backStackRef.current.length);
    if (prev && renditionRef.current) {
      void renditionRef.current.display(prev);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let cleanup: (() => void) | null = null;
    lastSizeRef.current = null;
    setError(null);

    async function load() {
      try {
        const mod = await import("epubjs");
        const ePub = mod.default;
        const container = hostRef.current;
        if (!container || cancelled) return;
        container.replaceChildren();

        const arrayBuf = new Uint8Array(bytes).buffer;
        const book = ePub(arrayBuf);
        let destroyed = false;
        cleanup = () => {
          if (destroyed) return;
          destroyed = true;
          renditionRef.current = null;
          lastSizeRef.current = null;
          spineResolveRef.current = null;
          clearIframeSelectionRef.current = null;
          try {
            book.destroy();
          } catch {
            // Ignore epubjs teardown errors on mid-display unmount
          }
        };
        if (cancelled) {
          cleanup();
          cleanup = null;
          return;
        }
        const rendition = book.renderTo(container, {
          width: "100%",
          height: "100%",
          spread: twoPageSpread ? "always" : "none",
          minSpreadWidth: 0,
          allowScriptedContent: false,
        });

        // Strip scripts / active tags / unsafe links inside EPUB iframe
        rendition.hooks.content.register((contents: { document?: Document; window?: Window }) => {
          if (contents.document) {
            sanitizeEpubDocument(contents.document, openExternal);
          }
          for (const iframe of Array.from(container.querySelectorAll("iframe"))) {
            const sb = iframe.getAttribute("sandbox");
            if (!sb || sb.includes("allow-scripts") || sb.includes("allow-top-navigation")) {
              iframe.setAttribute("sandbox", "allow-same-origin");
            }
          }
        });

        rendition.on("selected", (cfiRange: unknown, contents: unknown) => {
          const cfi = typeof cfiRange === "string" ? cfiRange : "";
          let text = "";
          if (typeof contents === "object" && contents !== null && "window" in contents) {
            const win = contents.window;
            if (typeof win === "object" && win !== null && "getSelection" in win && typeof win.getSelection === "function") {
              const getSel = win.getSelection;
              clearIframeSelectionRef.current = () => {
                const s: unknown = getSel.call(win);
                if (s && typeof s === "object" && "removeAllRanges" in s && typeof s.removeAllRanges === "function") {
                  s.removeAllRanges();
                }
              };
              const sel: unknown = getSel.call(win);
              if (sel && typeof sel === "object" && "toString" in sel && typeof sel.toString === "function") {
                text = String(sel.toString()).trim();
              }
            }
          }
          if (text.length > 0 && cfi.length > 0) {
            setSelection({ text, location: cfi });
          }
        });

        rendition.on("keydown", (event: unknown) => {
          if (destroyed || hasBlockingModalRef.current() || typeof event !== "object" || event === null || !("key" in event)) return;
          const key = event.key;
          if (key === "ArrowLeft") {
            void rendition.prev().catch(() => undefined);
          } else if (key === "ArrowRight") {
            void rendition.next().catch(() => undefined);
          }
        });

        rendition.on("relocated", (loc: unknown) => {
          if (typeof loc !== "object" || loc === null || !("start" in loc)) return;
          const start = loc.start;
          if (typeof start !== "object" || start === null) return;
          const cfi = "cfi" in start && typeof start.cfi === "string" ? start.cfi : "";
          let pct = 0;
          if (cfi && book.locations.length() > 0) {
            const rawPct = book.locations.percentageFromCfi(cfi);
            if (typeof rawPct === "number" && Number.isFinite(rawPct)) {
              pct = Math.round(rawPct * 100);
            }
          } else if ("percentage" in start && typeof start.percentage === "number" && Number.isFinite(start.percentage)) {
            pct = Math.round(start.percentage * 100);
          }
          if (cfi) {
            lastCfiRef.current = cfi;
            setProgressPct(pct);
            onPositionChange(cfi, pct);
          }
        });

        spineResolveRef.current = (cfi: string) => {
          try {
            const section = book.spine.get(cfi);
            return section && typeof section.href === "string" ? section.href : null;
          } catch {
            return null;
          }
        };

        renditionRef.current = {
          prev: () => (destroyed ? Promise.resolve() : rendition.prev().catch(() => undefined)),
          next: () => (destroyed ? Promise.resolve() : rendition.next().catch(() => undefined)),
          display: (target?: string) =>
            destroyed ? Promise.resolve() : rendition.display(target).catch(() => undefined),
          spread: (mode: string) => {
            if (destroyed) return;
            try {
              rendition.spread(mode);
            } catch {
              // Ignore post-unmount spread errors
            }
          },
          resize: (width: number, height: number) => {
            if (destroyed) return;
            try {
              rendition.resize(width, height);
            } catch {
              // Ignore post-unmount resize errors
            }
          },
          themes: {
            fontSize: (size: string) => {
              if (destroyed) return;
              try {
                rendition.themes.fontSize(size);
              } catch {
                // Ignore post-unmount theme errors
              }
            },
            font: (family: string) => {
              if (destroyed) return;
              try {
                rendition.themes.font(family);
              } catch {
                // Ignore post-unmount theme errors
              }
            },
            override: (name: string, value: string) => {
              if (destroyed) return;
              try {
                rendition.themes.override(name, value);
              } catch {
                // Ignore post-unmount theme errors
              }
            },
          },
        };

        await rendition
          .display(initialLocation.startsWith("epubcfi(") ? initialLocation : undefined)
          .catch((err: unknown) => {
            if (destroyed || cancelled) return;
            throw err;
          });
        if (cancelled || destroyed) {
          cleanup?.();
          cleanup = null;
          return;
        }
        setRenditionReady((v) => v + 1);

        // Load TOC & generate locations asynchronously
        void book.loaded.navigation
          .then((nav) => {
            if (cancelled) return;
            const flat: TocEntry[] = [];
            const walk = (items: ReadonlyArray<{ label?: string; href?: string; subitems?: ReadonlyArray<{ label?: string; href?: string }> }>) => {
              for (const item of items) {
                if (item.label && item.href) {
                  flat.push({ label: item.label.trim(), href: item.href });
                }
                if (item.subitems && item.subitems.length > 0) {
                  walk(item.subitems);
                }
              }
            };
            walk(nav.toc);
            setToc(flat);
          })
          .catch(() => undefined);

        void book.locations.generate(1600).catch(() => undefined);

        if (!hasCover) {
          void book
            .coverUrl()
            .then((url) =>
              typeof url === "string" && url.startsWith("blob:") ? extractCoverFromBlobUrl(url) : null,
            )
            .then((dataUrl) => {
              if (!cancelled && dataUrl) {
                onCoverExtracted(dataUrl);
              }
            })
            .catch(() => undefined);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(errorMessage(err));
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
      lastSizeRef.current = null;
      cleanup?.();
    };
    // Mount per bytes buffer; typography updates run in the effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bytes]);

  // Live typography & spread updates without remounting EPUB
  useEffect(() => {
    const r = renditionRef.current;
    if (!r) return;
    r.themes.fontSize(`${fontSize}px`);
    r.themes.font(fontFamily === "serif" ? "Georgia, 'Cormorant Garamond', serif" : "system-ui, sans-serif");
    r.themes.override("line-height", String(LINE_HEIGHT_VALUES[lineHeight]));
    r.spread(twoPageSpread ? "always" : "none");
    if (paper === "sepia") {
      r.themes.override("background", "#f5ecd7");
      r.themes.override("color", "#2b2118");
    } else if (paper === "dark") {
      r.themes.override("background", "#18181b");
      r.themes.override("color", "#e4e4e7");
    } else {
      r.themes.override("background", "transparent");
      r.themes.override("color", "inherit");
    }
  }, [renditionReady, fontSize, fontFamily, lineHeight, paper, twoPageSpread]);

  // Guarded ResizeObserver + rAF debounced resize for EPUB 2-page spread under App Zoom
  useEffect(() => {
    const r = renditionRef.current;
    const container = hostRef.current;
    if (!r || !container || renditionReady === 0) return;

    let rafId: number | null = null;

    const applyResize = () => {
      rafId = null;
      if (renditionRef.current !== r) {
        return;
      }
      const w = Math.floor(container.clientWidth);
      const h = Math.floor(container.clientHeight);
      if (w < 64 || h < 64) {
        return;
      }
      const evenW = twoPageSpread ? w - (w % 2) : w;
      const prev = lastSizeRef.current;
      if (prev && prev.w === evenW && prev.h === h && prev.spread === twoPageSpread) {
        return;
      }
      const spreadToggled = prev !== null && prev.spread !== twoPageSpread;
      lastSizeRef.current = { w: evenW, h, spread: twoPageSpread };
      r.resize(evenW, h);
      if (spreadToggled && lastCfiRef.current) {
        void r.display(lastCfiRef.current);
      }
    };

    const scheduleResize = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
      rafId = requestAnimationFrame(applyResize);
    };

    scheduleResize();

    if (typeof ResizeObserver === "undefined") {
      return () => {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
        }
      };
    }

    const observer = new ResizeObserver(scheduleResize);
    observer.observe(container);
    return () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
      observer.disconnect();
    };
  }, [renditionReady, twoPageSpread, appZoom, pageMargin]);

  const tocMarkCounts = useMemo(() => {
    const counts = new Map<string, number>();
    const resolve = spineResolveRef.current;
    if (!resolve || renditionReady === 0) return counts;
    for (const loc of highlightLocations) {
      if (!loc.startsWith("epubcfi(")) continue;
      const spineHref = resolve(loc);
      if (!spineHref) continue;
      const normalized = normalizeTocHref(spineHref);
      if (!normalized) continue;
      counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
    }
    return counts;
  }, [highlightLocations, renditionReady]);

  // Jump to requested CFI location
  useEffect(() => {
    if (!jumpToLocation || !renditionRef.current) return;
    if (jumpToLocation.location.startsWith("epubcfi(")) {
      pushBackStack();
      void renditionRef.current.display(jumpToLocation.location);
    }
  }, [jumpToLocation, pushBackStack]);

  // Parent window keyboard shortcuts
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (hasBlockingModal() || isEditableKeyboardEvent(event)) return;
      if (event.altKey && event.key === "ArrowLeft") {
        event.preventDefault();
        goBackStack();
        return;
      }
      if (event.key === "ArrowLeft") {
        void renditionRef.current?.prev();
      } else if (event.key === "ArrowRight") {
        void renditionRef.current?.next();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goBackStack, hasBlockingModal]);

  if (error) {
    return (
      <p className="p-4 text-xs text-destructive" role="alert">
        Could not render EPUB: {error}
      </p>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Typography & Navigation Chrome */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card/60 px-3 py-1.5 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Toggle table of contents"
            onClick={() => setTocOpen((v) => !v)}
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 ${
              tocOpen ? "border-primary bg-accent text-foreground" : "border-border bg-background hover:bg-accent"
            }`}
          >
            <ListTree size={12} aria-hidden="true" />
            TOC
          </button>
          <button
            type="button"
            aria-label="Previous EPUB page"
            onClick={() => void renditionRef.current?.prev()}
            className="rounded border border-border bg-background p-1 hover:bg-accent"
          >
            <ChevronLeft size={13} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Next EPUB page"
            onClick={() => void renditionRef.current?.next()}
            className="rounded border border-border bg-background p-1 hover:bg-accent"
          >
            <ChevronRight size={13} aria-hidden="true" />
          </button>
          {backDepth > 0 ? (
            <button
              type="button"
              title="Back to previous spot (Alt+Left)"
              onClick={goBackStack}
              className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[11px] hover:bg-accent"
            >
              <ArrowLeft size={11} aria-hidden="true" />
              Back
            </button>
          ) : null}
          <span className="font-mono text-[11px] text-muted-foreground">{progressPct}%</span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            aria-label="Decrease font size"
            onClick={() => setFontSize((s) => Math.max(14, s - 1))}
            className="rounded border border-border bg-background px-1.5 py-0.5 hover:bg-accent"
          >
            A-
          </button>
          <span className="w-8 text-center font-mono text-[11px]">{fontSize}</span>
          <button
            type="button"
            aria-label="Increase font size"
            onClick={() => setFontSize((s) => Math.min(24, s + 1))}
            className="rounded border border-border bg-background px-1.5 py-0.5 hover:bg-accent"
          >
            A+
          </button>
          <button
            type="button"
            onClick={() => setFontFamily((f) => (f === "serif" ? "sans" : "serif"))}
            className="rounded border border-border bg-background px-2 py-0.5 text-[11px] hover:bg-accent"
          >
            {fontFamily === "serif" ? "Serif" : "Sans"}
          </button>
          <select
            aria-label="EPUB line height"
            title="Line height"
            value={lineHeight}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "compact" || v === "normal" || v === "relaxed") {
                setLineHeight(v);
                saveEpubTypographyPrefs({ lineHeight: v, margin: pageMargin });
              }
            }}
            className="rounded border border-border bg-background px-1.5 py-0.5 text-[11px] hover:bg-accent"
          >
            <option value="compact">LH: Compact</option>
            <option value="normal">LH: Normal</option>
            <option value="relaxed">LH: Relaxed</option>
          </select>
          <select
            aria-label="EPUB page margins"
            title="Page margins"
            value={pageMargin}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "narrow" || v === "medium" || v === "wide") {
                setPageMargin(v);
                saveEpubTypographyPrefs({ lineHeight, margin: v });
              }
            }}
            className="rounded border border-border bg-background px-1.5 py-0.5 text-[11px] hover:bg-accent"
          >
            <option value="narrow">Margin: Narrow</option>
            <option value="medium">Margin: Medium</option>
            <option value="wide">Margin: Wide</option>
          </select>
          {(["auto", "sepia", "dark"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setPaper(mode)}
              className={`rounded border px-1.5 py-0.5 text-[11px] capitalize ${
                paper === mode ? "border-primary bg-accent font-medium" : "border-border bg-background hover:bg-accent"
              }`}
            >
              {mode}
            </button>
          ))}
          <button
            type="button"
            title="Toggle 2-page open-book spread"
            aria-label="Toggle 2-page spread"
            onClick={() => setTwoPageSpread((v) => !v)}
            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] ${
              twoPageSpread ? "border-primary bg-accent font-medium" : "border-border bg-background hover:bg-accent"
            }`}
          >
            <Columns2 size={11} aria-hidden="true" />
            Spread
          </button>
        </div>
      </div>

      {selection ? (
        <div className="border-b border-border bg-card/40 px-3 py-1.5">
          <FloatingSelectionBar
            selection={selection}
            onSaveQuote={() => {
              onCaptureQuote(selection);
              clearEpubSelection();
            }}
            onMarkTerm={() => {
              onCaptureTerm(selection);
              clearEpubSelection();
            }}
            studyCoachLabel={studyCoachLabel}
            researchLabel={researchLabel}
            onAskStudyCoach={() => {
              onAskAgent("study_coach", selection);
              clearEpubSelection();
            }}
            onAskResearch={() => {
              onAskAgent("research", selection);
              clearEpubSelection();
            }}
            onClear={clearEpubSelection}
          />
        </div>
      ) : null}

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {tocOpen ? (
          <aside className="w-60 shrink-0 overflow-y-auto border-r border-border bg-card p-2 text-xs">
            <div className="mb-1.5 flex items-center justify-between px-1 font-medium text-foreground">
              <span>Contents</span>
              <span className="text-[10px] text-muted-foreground">{highlightLocations.length} marks</span>
            </div>
            {toc.length === 0 ? (
              <p className="px-1 text-muted-foreground">No TOC entries in this EPUB.</p>
            ) : (
              <div className="space-y-0.5">
                {toc.map((entry, i) => {
                  const normalizedEntryHref = normalizeTocHref(entry.href);
                  let chapterMarks = tocMarkCounts.get(normalizedEntryHref) ?? 0;
                  if (chapterMarks === 0 && normalizedEntryHref.length > 0) {
                    for (const [spineHref, cnt] of tocMarkCounts.entries()) {
                      if (
                        spineHref.endsWith(`/${normalizedEntryHref}`) ||
                        normalizedEntryHref.endsWith(`/${spineHref}`)
                      ) {
                        chapterMarks += cnt;
                      }
                    }
                  }
                  return (
                    <button
                      key={`${entry.href}-${i}`}
                      type="button"
                      onClick={() => {
                        pushBackStack();
                        void renditionRef.current?.display(entry.href);
                      }}
                      className="flex w-full items-center justify-between gap-1.5 rounded px-2 py-1 text-left hover:bg-accent"
                    >
                      <span className="truncate">{entry.label}</span>
                      {chapterMarks >= 1 ? (
                        <span
                          title={`${chapterMarks} mark${chapterMarks === 1 ? "" : "s"} in chapter`}
                          className="shrink-0 rounded-full bg-primary/15 px-1.5 py-0.5 font-mono text-[10px] text-primary"
                        >
                          {chapterMarks}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            )}
          </aside>
        ) : null}

        <div
          style={{
            paddingLeft: PAGE_MARGIN_VALUES[pageMargin],
            paddingRight: PAGE_MARGIN_VALUES[pageMargin],
          }}
          className={`min-h-0 flex-1 overflow-hidden py-4 ${
            paper === "sepia" ? "bg-[#f5ecd7]" : paper === "dark" ? "bg-[#18181b]" : "bg-background"
          }`}
        >
          <div
            ref={hostRef}
            className={`mx-auto h-full w-full ${twoPageSpread ? "max-w-5xl" : "max-w-[var(--desk-prose-measure,68ch)]"}`}
          />
        </div>
      </div>
    </div>
  );
}

function MarkdownBookViewer({
  bytes,
  onCaptureQuote,
  onCaptureTerm,
  onAskAgent,
  studyCoachLabel,
  researchLabel,
}: {
  bytes: Uint8Array;
  onCaptureQuote: (capture: ReaderSelectionCapture) => void;
  onCaptureTerm: (capture: ReaderSelectionCapture) => void;
  onAskAgent: (role: LibraryAgentRole, capture: ReaderSelectionCapture) => void;
  studyCoachLabel: string;
  researchLabel: string;
}) {
  const [focusDim, setFocusDim] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);
  const [selection, setSelection] = useState<ReaderSelectionCapture | null>(null);

  const tooLarge = bytes.byteLength > MAX_MD_RENDER_BYTES;
  const text = useMemo(() => {
    if (tooLarge) return "";
    return new TextDecoder("utf-8").decode(bytes);
  }, [bytes, tooLarge]);

  const headings = useMemo(() => {
    return parseMarkdownBlocks(text)
      .filter((b): b is Extract<typeof b, { kind: "heading" }> => b.kind === "heading")
      .map((h) => ({ line: h.lineIndex, level: h.level, text: h.text }));
  }, [text]);

  if (tooLarge) {
    return (
      <div className="p-6 text-xs text-muted-foreground">
        This Markdown file exceeds the 5 MiB interactive display cap ({Math.round(bytes.byteLength / 1024 / 1024)} MiB).
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-card/60 px-3 py-1.5 text-xs">
        <button
          type="button"
          onClick={() => setTocOpen((v) => !v)}
          className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 hover:bg-accent"
        >
          <ListTree size={12} aria-hidden="true" />
          Headings ({headings.length})
        </button>
        <button
          type="button"
          onClick={() => setFocusDim((v) => !v)}
          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 ${
            focusDim ? "border-primary bg-accent font-medium" : "border-border bg-background hover:bg-accent"
          }`}
        >
          <Eye size={12} aria-hidden="true" />
          Focus Ruler
        </button>
      </div>

      {selection ? (
        <div className="border-b border-border bg-card/40 px-3 py-1.5">
          <FloatingSelectionBar
            selection={selection}
            onSaveQuote={() => {
              onCaptureQuote(selection);
              setSelection(null);
            }}
            onMarkTerm={() => {
              onCaptureTerm(selection);
              setSelection(null);
            }}
            studyCoachLabel={studyCoachLabel}
            researchLabel={researchLabel}
            onAskStudyCoach={() => {
              onAskAgent("study_coach", selection);
              setSelection(null);
            }}
            onAskResearch={() => {
              onAskAgent("research", selection);
              setSelection(null);
            }}
            onClear={() => setSelection(null)}
          />
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {tocOpen ? (
          <aside className="w-56 shrink-0 overflow-y-auto border-r border-border bg-card p-2 text-xs">
            {headings.map((h) => (
              <button
                key={h.line}
                type="button"
                style={{ paddingLeft: `${(h.level - 1) * 10 + 8}px` }}
                onClick={() => {
                  const el = document.getElementById(`md-heading-${h.line}`);
                  el?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
                className="block w-full truncate rounded py-1 pr-2 text-left hover:bg-accent"
              >
                {h.text}
              </button>
            ))}
          </aside>
        ) : null}
        <div
          className="min-h-0 flex-1 overflow-y-auto px-6 py-5"
          onMouseUp={() => {
            const sel = window.getSelection()?.toString().trim() ?? "";
            if (sel.length > 0) {
              setSelection({ text: sel, location: "Markdown" });
            }
          }}
        >
          <div className="mx-auto max-w-[var(--desk-prose-measure,68ch)]">
            <Markdown source={text} headingIds focusDim={focusDim} />
          </div>
        </div>
      </div>
    </div>
  );
}

export function LocalBookViewer({
  book,
  initialLocation,
  hasCover,
  jumpToLocation,
  highlightLocations,
  onPositionChange,
  onCoverExtracted,
  onCaptureQuote,
  onCaptureTerm,
  onAskAgent,
  studyCoachLabel,
  researchLabel,
  onRelocate,
}: LocalBookViewerProps) {
  const desk = useDesk();
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setBytes(null);
    setError(null);
    if (book.source_kind !== "pdf" && book.source_kind !== "epub" && book.source_kind !== "md") {
      return;
    }
    setLoading(true);
    desk
      .readBookFile(book.id)
      .then((data) => {
        if (!cancelled) {
          setBytes(data);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(errorMessage(err));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [book.id, book.source_kind, book.source_path]);

  if (book.source_kind === "manual" || book.source_kind === "url") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
        <BookOpen size={24} className="opacity-40" aria-hidden="true" />
        <p className="font-medium text-foreground">{book.title}</p>
        <p>No local .epub, .pdf, or .md file is attached to this book.</p>
        <p>Use Calibre-Web mode above or attach a local file to read side-by-side.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
        Loading {book.source_kind.toUpperCase()}…
      </div>
    );
  }

  if (error) {
    return (
      <div className="m-4 space-y-2 rounded-md border border-destructive/40 bg-destructive/10 p-4 text-xs" role="alert">
        <p className="text-destructive">{error}</p>
        <button
          type="button"
          onClick={onRelocate}
          className="inline-flex items-center gap-1.5 rounded border border-border bg-background px-2.5 py-1 text-xs hover:bg-accent"
        >
          <FolderSearch size={13} aria-hidden="true" />
          Relocate File
        </button>
      </div>
    );
  }

  if (!bytes) {
    return null;
  }

  if (book.source_kind === "pdf") {
    return (
      <PdfViewer
        bytes={bytes}
        initialLocation={initialLocation}
        hasCover={hasCover}
        jumpToLocation={jumpToLocation}
        onPositionChange={onPositionChange}
        onCoverExtracted={onCoverExtracted}
        onCaptureQuote={onCaptureQuote}
        onCaptureTerm={onCaptureTerm}
        onAskAgent={onAskAgent}
        studyCoachLabel={studyCoachLabel}
        researchLabel={researchLabel}
      />
    );
  }

  if (book.source_kind === "epub") {
    return (
      <EpubViewer
        bytes={bytes}
        initialLocation={initialLocation}
        hasCover={hasCover}
        jumpToLocation={jumpToLocation}
        highlightLocations={highlightLocations}
        onPositionChange={onPositionChange}
        onCoverExtracted={onCoverExtracted}
        onCaptureQuote={onCaptureQuote}
        onCaptureTerm={onCaptureTerm}
        onAskAgent={onAskAgent}
        studyCoachLabel={studyCoachLabel}
        researchLabel={researchLabel}
      />
    );
  }

  return (
    <MarkdownBookViewer
      bytes={bytes}
      onCaptureQuote={onCaptureQuote}
      onCaptureTerm={onCaptureTerm}
      onAskAgent={onAskAgent}
      studyCoachLabel={studyCoachLabel}
      researchLabel={researchLabel}
    />
  );
}
