import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BookOpen, Copy, Download, FileCode2, Image as ImageIcon, Mic, Printer, Share2, X } from "lucide-react";
import { errorMessage, useDesk } from "@/desk";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { canvasToPngArrayBuffer, OG_COVER_SWATCHES, renderOgCoverCanvas } from "./ogCoverCanvas";
import { serializeMarkdownToHtml, splitMarkdownIntoEpubChapters } from "./packagingHtml";
import { buildScriptBreakdown, buildSubstackNote, buildXThread } from "./packagingSocial";
import { analyzeReadability } from "./readability";

type PackagingTab = "html" | "social" | "script" | "print" | "cover";

function safeSlug(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "manuscript"
  );
}

export function PackagingDrawer({
  title,
  body,
  onClose,
  onNotify,
}: {
  title: string;
  body: string;
  onClose: () => void;
  onNotify: (message: string, tone: "success" | "error" | "info") => void;
}) {
  const desk = useDesk();
  const drawerId = useId();
  useDismissLayer(`packaging-drawer-${drawerId}`, DISMISS_PRIORITY.blockingModal, true, onClose, {
    occludesWebview: true,
  });

  const [tab, setTab] = useState<PackagingTab>("html");
  const [author, setAuthor] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [swatchId, setSwatchId] = useState(OG_COVER_SWATCHES[0]?.id ?? "obsidian");
  const [exporting, setExporting] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const readability = useMemo(() => analyzeReadability(body), [body]);
  const clipboardHtml = useMemo(
    () => serializeMarkdownToHtml(body, { title, mode: "clipboard" }),
    [body, title],
  );
  const printHtml = useMemo(
    () => serializeMarkdownToHtml(body, { title, mode: "print" }),
    [body, title],
  );
  const xThread = useMemo(() => buildXThread(body), [body]);
  const substackNote = useMemo(() => buildSubstackNote(title, body), [title, body]);
  const script = useMemo(() => buildScriptBreakdown(body), [body]);
  const fallbackSwatch = OG_COVER_SWATCHES[0] ?? {
    id: "obsidian",
    label: "Obsidian",
    bg: "#111318",
    fg: "#f4f4f5",
    accent: "#6366f1",
    muted: "#a1a1aa",
  };
  const activeSwatch = useMemo(
    () => OG_COVER_SWATCHES.find((s) => s.id === swatchId) ?? fallbackSwatch,
    [swatchId],
  );

  useEffect(() => {
    if (tab !== "cover" || !canvasRef.current) return;
    renderOgCoverCanvas(canvasRef.current, {
      title: title || "Untitled",
      subtitle,
      author,
      swatch: activeSwatch,
    });
  }, [tab, title, subtitle, author, activeSwatch]);

  async function copyRichHtml() {
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        const htmlBlob = new Blob([clipboardHtml], { type: "text/html" });
        const textBlob = new Blob([body], { type: "text/plain" });
        await navigator.clipboard.write([
          new ClipboardItem({ "text/html": htmlBlob, "text/plain": textBlob }),
        ]);
      } else {
        await navigator.clipboard.writeText(clipboardHtml);
      }
      onNotify("Copied Rich HTML to clipboard.", "success");
    } catch {
      onNotify("Clipboard write unavailable.", "error");
    }
  }

  async function copyPlain(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      onNotify(`Copied ${label}.`, "success");
    } catch {
      onNotify("Clipboard write unavailable.", "error");
    }
  }

  async function exportHtml() {
    setExporting(true);
    try {
      if (!desk.isDesktop) {
        const blob = new Blob([printHtml], { type: "text/html" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${safeSlug(title)}.html`;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        onNotify("Downloaded standalone HTML.", "success");
        return;
      }
      const path = await desk.saveFile({
        title: "Export Standalone HTML",
        defaultPath: `${safeSlug(title)}.html`,
        filters: [{ name: "HTML", extensions: ["html"] }],
      });
      if (!path) return;
      await desk.exportDraftHtml(path, printHtml);
      onNotify("Exported standalone HTML.", "success");
    } catch (err) {
      onNotify(errorMessage(err), "error");
    } finally {
      setExporting(false);
    }
  }

  async function exportEpub() {
    setExporting(true);
    try {
      if (!desk.isDesktop) {
        onNotify("EPUB 3 export requires the desktop app.", "info");
        return;
      }
      const path = await desk.saveFile({
        title: "Export EPUB 3",
        defaultPath: `${safeSlug(title)}.epub`,
        filters: [{ name: "EPUB", extensions: ["epub"] }],
      });
      if (!path) return;
      const chapters = splitMarkdownIntoEpubChapters(body, title || "Untitled");
      await desk.exportDraftEpub({
        path,
        title: title || "Untitled",
        author: author.trim(),
        chapters,
      });
      onNotify("Exported EPUB 3.", "success");
    } catch (err) {
      onNotify(errorMessage(err), "error");
    } finally {
      setExporting(false);
    }
  }

  async function exportCoverPng() {
    if (!canvasRef.current) return;
    setExporting(true);
    try {
      const buf = await canvasToPngArrayBuffer(canvasRef.current);
      if (!desk.isDesktop) {
        const blob = new Blob([buf], { type: "image/png" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${safeSlug(title)}-og.png`;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        onNotify("Downloaded OG Cover PNG.", "success");
        return;
      }
      const path = await desk.saveFile({
        title: "Save OG Cover PNG",
        defaultPath: `${safeSlug(title)}-og.png`,
        filters: [{ name: "PNG Image", extensions: ["png"] }],
      });
      if (!path) return;
      await desk.exportDraftPng(path, buf);
      onNotify("Saved OG Cover PNG.", "success");
    } catch (err) {
      onNotify(errorMessage(err), "error");
    } finally {
      setExporting(false);
    }
  }

  function handlePrint() {
    const blob = new Blob([printHtml], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.position = "fixed";
    frame.style.right = "0";
    frame.style.bottom = "0";
    frame.style.width = "0";
    frame.style.height = "0";
    frame.style.border = "0";
    const cleanup = () => {
      frame.remove();
      URL.revokeObjectURL(url);
    };
    frame.addEventListener(
      "load",
      () => {
        try {
          frame.contentWindow?.focus();
          frame.contentWindow?.print();
        } finally {
          window.setTimeout(cleanup, 1000);
        }
      },
      { once: true },
    );
    frame.src = url;
    document.body.appendChild(frame);
  }

  const drawerNode = (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Multi-Channel Packaging Drawer"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="flex h-full max-h-[100dvh] w-[520px] max-w-[96vw] flex-col border-l border-border bg-card shadow-2xl">
        <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-foreground">
              Package: {title || "Untitled"}
            </h2>
            <p className="text-[11px] tabular-nums text-muted-foreground">
              {readability.words.toLocaleString()} words · Grade {readability.fleschKincaidGrade} · Hook{" "}
              {readability.hookLabel} ({readability.hookScore})
            </p>
          </div>
          <button
            type="button"
            aria-label="Close packaging drawer"
            onClick={onClose}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </header>

        <nav className="grid grid-cols-5 gap-1 border-b border-border p-1.5 text-[11px]" role="tablist">
          {(
            [
              { id: "html", label: "HTML", icon: FileCode2 },
              { id: "social", label: "Social", icon: Share2 },
              { id: "script", label: "Script", icon: Mic },
              { id: "print", label: "Print/EPUB", icon: BookOpen },
              { id: "cover", label: "OG Cover", icon: ImageIcon },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`inline-flex flex-col items-center gap-0.5 rounded px-1 py-1.5 font-medium ${
                tab === item.id
                  ? "bg-accent text-accent-foreground"
                  : "text-muted-foreground hover:bg-accent/50"
              }`}
            >
              <item.icon size={13} aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 text-xs">
          {tab === "html" ? (
            <div className="space-y-3">
              <p className="text-muted-foreground">
                Lossless semantic HTML for Substack, Ghost, Medium, and Google Docs. Local images and
                embeds degrade to clean placeholders with zero external CDNs or scripts.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void copyRichHtml()}
                  className="inline-flex items-center gap-1.5 rounded bg-primary px-3 py-1.5 font-medium text-primary-foreground hover:opacity-90"
                >
                  <Copy size={12} aria-hidden="true" />
                  Copy Rich HTML
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => void exportHtml()}
                  className="inline-flex items-center gap-1.5 rounded border border-border bg-background px-3 py-1.5 font-medium hover:bg-accent disabled:opacity-50"
                >
                  <Download size={12} aria-hidden="true" />
                  Export .html
                </button>
              </div>
              <pre className="max-h-[55vh] overflow-auto rounded border border-border bg-background p-3 font-mono text-[11px] text-foreground">
                {clipboardHtml}
              </pre>
            </div>
          ) : tab === "social" ? (
            <div className="space-y-4">
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-foreground">
                    X Thread ({xThread.posts.length} posts)
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      void copyPlain(
                        xThread.posts.map((p) => p.text).join("\n\n---\n\n"),
                        "X thread",
                      )
                    }
                    className="rounded border border-border bg-background px-2 py-1 text-[10px] hover:bg-accent"
                  >
                    Copy All
                  </button>
                </div>
                {xThread.hookWarning ? (
                  <p className="rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px]">
                    {xThread.hookWarning}
                  </p>
                ) : null}
                <ul className="space-y-2">
                  {xThread.posts.map((post) => (
                    <li
                      key={post.index}
                      className="rounded border border-border bg-background p-2.5 space-y-1"
                    >
                      <div className="whitespace-pre-wrap text-[11px] text-foreground">{post.text}</div>
                      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                        <span className={post.overLimit ? "font-semibold text-destructive" : "tabular-nums"}>
                          {post.chars}/280 chars
                        </span>
                        <button
                          type="button"
                          onClick={() => void copyPlain(post.text, `post ${post.index}`)}
                          className="hover:text-foreground hover:underline"
                        >
                          Copy
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="space-y-2 border-t border-border pt-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-foreground">Substack Note</h3>
                  <button
                    type="button"
                    onClick={() => void copyPlain(substackNote, "Substack Note")}
                    className="rounded border border-border bg-background px-2 py-1 text-[10px] hover:bg-accent"
                  >
                    Copy Note
                  </button>
                </div>
                <div className="whitespace-pre-wrap rounded border border-border bg-background p-2.5 text-[11px]">
                  {substackNote}
                </div>
              </section>
            </div>
          ) : tab === "script" ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between rounded border border-border bg-background px-3 py-2">
                <span className="font-medium text-foreground">Estimated Spoken Time (~140 wpm)</span>
                <span className="font-mono text-sm font-semibold tabular-nums text-primary">
                  {script.totalDurationLabel}
                </span>
              </div>
              <ul className="space-y-2">
                {script.segments.map((seg) => (
                  <li key={seg.index} className="rounded border border-border bg-background p-2.5 space-y-1">
                    <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                      <span className="font-mono font-semibold text-primary">
                        {seg.startLabel} – {seg.endLabel}
                      </span>
                      <span className="tabular-nums">{seg.words}w</span>
                    </div>
                    {seg.cues.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {seg.cues.map((cue, idx) => (
                          <span
                            key={`${seg.index}-cue-${idx}`}
                            className="rounded border border-primary/40 bg-primary/10 px-1.5 py-0.5 font-mono text-[9px] text-primary"
                          >
                            {cue}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    <p className="text-[11px] text-foreground">{seg.spokenText}</p>
                  </li>
                ))}
              </ul>
            </div>
          ) : tab === "print" ? (
            <div className="space-y-3">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-foreground">Author (for EPUB metadata)</span>
                <input
                  type="text"
                  value={author}
                  onChange={(e) => setAuthor(e.currentTarget.value)}
                  placeholder="Optional author name"
                  className="rounded border border-border bg-background px-2 py-1.5 text-xs outline-none focus:border-primary"
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handlePrint}
                  className="inline-flex items-center gap-1.5 rounded bg-primary px-3 py-1.5 font-medium text-primary-foreground hover:opacity-90"
                >
                  <Printer size={12} aria-hidden="true" />
                  Print / Save PDF
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => void exportEpub()}
                  className="inline-flex items-center gap-1.5 rounded border border-border bg-background px-3 py-1.5 font-medium hover:bg-accent disabled:opacity-50"
                >
                  <BookOpen size={12} aria-hidden="true" />
                  Export EPUB 3
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => void exportHtml()}
                  className="inline-flex items-center gap-1.5 rounded border border-border bg-background px-3 py-1.5 font-medium hover:bg-accent disabled:opacity-50"
                >
                  <Download size={12} aria-hidden="true" />
                  Export .html
                </button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                EPUB 3 archives are generated in pure Rust with stored <code>mimetype</code>, IEEE CRC-32,
                XML control-character stripping, and sequential chapter paths (16 MiB cap).
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <canvas
                ref={canvasRef}
                className="w-full rounded-[var(--desk-radius)] border border-border shadow-sm"
              />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-foreground">Subtitle</span>
                  <input
                    type="text"
                    value={subtitle}
                    onChange={(e) => setSubtitle(e.currentTarget.value)}
                    placeholder="Concise deck or summary"
                    className="rounded border border-border bg-background px-2 py-1.5 outline-none focus:border-primary"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-foreground">Author</span>
                  <input
                    type="text"
                    value={author}
                    onChange={(e) => setAuthor(e.currentTarget.value)}
                    placeholder="Author name"
                    className="rounded border border-border bg-background px-2 py-1.5 outline-none focus:border-primary"
                  />
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {OG_COVER_SWATCHES.map((sw) => (
                  <button
                    key={sw.id}
                    type="button"
                    onClick={() => setSwatchId(sw.id)}
                    className={`rounded border px-2.5 py-1 text-[11px] font-medium ${
                      swatchId === sw.id
                        ? "border-primary bg-accent text-accent-foreground"
                        : "border-border bg-background hover:bg-accent/50"
                    }`}
                  >
                    {sw.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={exporting}
                onClick={() => void exportCoverPng()}
                className="inline-flex items-center gap-1.5 rounded bg-primary px-3 py-1.5 font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                <Download size={12} aria-hidden="true" />
                Save 1200×630 PNG
              </button>
            </div>
          )}
        </div>
      </aside>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(drawerNode, document.body) : drawerNode;
}
