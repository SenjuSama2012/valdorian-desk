import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";

const MAX_COVER_WIDTH = 240;
const MAX_COVER_HEIGHT = 360;
const MAX_COVER_DATA_URL_LENGTH = 190_000;

export const MAX_COVER_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_COVER_DECODED_DIMENSION = 4096;
export const MAX_PDF_COVER_CANVAS_PX = 1024;
export const COVER_EXTRACT_TIMEOUT_MS = 10_000;

export type AllowedCoverMime = "image/png" | "image/jpeg" | "image/webp";

export function validateCoverImageBytes(bytes: Uint8Array): AllowedCoverMime | null {
  if (bytes.byteLength <= 0 || bytes.byteLength > MAX_COVER_UPLOAD_BYTES) {
    return null;
  }
  // PNG: 89 50 4E 47
  if (
    bytes.byteLength >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  // JPEG: FF D8 FF
  if (
    bytes.byteLength >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "image/jpeg";
  }
  // WebP: RIFF....WEBP
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

export function createSafeCoverBlob(bytes: Uint8Array): Blob | null {
  const mime = validateCoverImageBytes(bytes);
  if (!mime) return null;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy], { type: mime });
}

export function computePdfCoverScale(width: number, height: number): number {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return 0;
  }
  const maxDim = Math.max(width, height);
  return Math.min(0.6, MAX_PDF_COVER_CANVAS_PX / maxDim);
}

export function resizeCanvasToCoverDataUrl(sourceCanvas: HTMLCanvasElement): string | null {
  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;
  if (
    srcW <= 0 ||
    srcH <= 0 ||
    srcW > MAX_COVER_DECODED_DIMENSION ||
    srcH > MAX_COVER_DECODED_DIMENSION
  ) {
    return null;
  }
  const ratio = Math.min(MAX_COVER_WIDTH / srcW, MAX_COVER_HEIGHT / srcH, 1);
  const targetW = Math.max(1, Math.round(srcW * ratio));
  const targetH = Math.max(1, Math.round(srcH * ratio));
  const out = document.createElement("canvas");
  out.width = targetW;
  out.height = targetH;
  const ctx = out.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(sourceCanvas, 0, 0, targetW, targetH);
  const dataUrl = out.toDataURL("image/jpeg", 0.8);
  return dataUrl.length <= MAX_COVER_DATA_URL_LENGTH ? dataUrl : null;
}

export async function resizeImageSourceToCoverDataUrl(source: Blob | string): Promise<string | null> {
  const objectUrl = typeof source === "string" ? source : URL.createObjectURL(source);
  const shouldRevoke = typeof source !== "string";
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode cover image."));
      el.src = objectUrl;
    });
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (
      srcW <= 0 ||
      srcH <= 0 ||
      srcW > MAX_COVER_DECODED_DIMENSION ||
      srcH > MAX_COVER_DECODED_DIMENSION
    ) {
      return null;
    }
    const ratio = Math.min(MAX_COVER_WIDTH / srcW, MAX_COVER_HEIGHT / srcH, 1);
    const targetW = Math.max(1, Math.round(srcW * ratio));
    const targetH = Math.max(1, Math.round(srcH * ratio));
    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, targetW, targetH);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    return dataUrl.length <= MAX_COVER_DATA_URL_LENGTH ? dataUrl : null;
  } catch {
    return null;
  } finally {
    if (shouldRevoke) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

export async function extractCoverFromBlobUrl(blobUrl: string): Promise<string | null> {
  if (!blobUrl.startsWith("blob:")) {
    return null;
  }
  try {
    const resp = await fetch(blobUrl);
    if (!resp.ok) return null;
    const coverBytes = new Uint8Array(await resp.arrayBuffer());
    const safeBlob = createSafeCoverBlob(coverBytes);
    if (!safeBlob) return null;
    return await resizeImageSourceToCoverDataUrl(safeBlob);
  } catch {
    return null;
  }
}

const MAX_SPINE_XHTML_CHARS = 512_000;
const MAX_EPUB_ARCHIVE_PATH_CHARS = 1024;
const XLINK_NS = "http://www.w3.org/1999/xlink";

export function extractFirstImageRefFromXhtml(xhtml: string): string | null {
  if (xhtml.length === 0 || xhtml.length > MAX_SPINE_XHTML_CHARS) {
    return null;
  }
  if (typeof DOMParser === "undefined") {
    return null;
  }
  const parser = new DOMParser();
  let doc = parser.parseFromString(xhtml, "application/xhtml+xml");
  if (doc.querySelector("parsererror")) {
    doc = parser.parseFromString(xhtml, "text/html");
  }

  const img = doc.querySelector("img[src]");
  const imgSrc = img?.getAttribute("src")?.trim();
  if (imgSrc) {
    return imgSrc;
  }

  const svgImages = doc.querySelectorAll("image");
  for (const el of svgImages) {
    const href =
      el.getAttribute("href")?.trim() ||
      el.getAttributeNS(XLINK_NS, "href")?.trim() ||
      el.getAttribute("xlink:href")?.trim() ||
      "";
    if (href.length > 0) {
      return href;
    }
  }

  return null;
}

export function resolveEpubArchivePath(baseArchivePath: string, relativeRef: string): string | null {
  const trimmedRef = relativeRef.trim();
  if (
    trimmedRef.length === 0 ||
    trimmedRef.length > MAX_EPUB_ARCHIVE_PATH_CHARS ||
    trimmedRef.startsWith("//") ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmedRef)
  ) {
    return null;
  }
  const withoutFragment = trimmedRef.split("#")[0]?.split("?")[0]?.trim() ?? "";
  if (withoutFragment.length === 0) {
    return null;
  }
  const normalizedBase = baseArchivePath.startsWith("/")
    ? baseArchivePath
    : `/${baseArchivePath}`;
  try {
    const resolved = new URL(withoutFragment, `https://epub.local${normalizedBase}`);
    if (resolved.origin !== "https://epub.local") {
      return null;
    }
    const pathname = resolved.pathname;
    return pathname.startsWith("/") && pathname.length > 1 ? pathname : null;
  } catch {
    return null;
  }
}

async function extractEpubCoverDataUrl(
  bytes: Uint8Array,
  timeoutMs: number,
): Promise<string | null> {
  let book: {
    coverUrl: () => Promise<string | null>;
    destroy: () => void;
  } | null = null;
  let destroyed = false;
  let timedOut = false;

  const teardown = () => {
    if (destroyed) return;
    destroyed = true;
    if (book) {
      try {
        book.destroy();
      } catch {
        // Ignore teardown errors
      }
      book = null;
    }
  };

  let timerId: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<null>((resolve) => {
    timerId = setTimeout(() => {
      timedOut = true;
      teardown();
      resolve(null);
    }, timeoutMs);
  });

  const workPromise = (async (): Promise<string | null> => {
    try {
      const mod = await import("epubjs");
      if (timedOut) return null;
      const ePub = mod.default;
      const arrayBuf = new Uint8Array(bytes).buffer;
      const opened = ePub(arrayBuf);
      book = opened;
      if (timedOut) {
        teardown();
        return null;
      }

      const coverUrl = await opened.coverUrl();
      if (timedOut) return null;
      if (typeof coverUrl === "string" && coverUrl.startsWith("blob:")) {
        const direct = await extractCoverFromBlobUrl(coverUrl);
        if (direct) {
          return direct;
        }
      }

      // Fallback: inspect spine item 0 (e.g. cover.xhtml / titlepage.xhtml) for the first <img> or <svg><image>
      await opened.ready;
      if (timedOut) return null;
      const firstSection = opened.spine.get(0);
      if (!firstSection) return null;
      const rawSectionPath =
        firstSection.canonical || firstSection.url || opened.path.resolve(firstSection.href);
      if (!rawSectionPath) return null;
      const sectionArchivePath = rawSectionPath.startsWith("/")
        ? rawSectionPath
        : `/${rawSectionPath}`;
      const xhtml = await opened.archive.getText(sectionArchivePath);
      if (timedOut || typeof xhtml !== "string" || xhtml.length === 0) {
        return null;
      }
      const imageRef = extractFirstImageRefFromXhtml(xhtml);
      if (!imageRef) return null;
      const imageArchivePath = resolveEpubArchivePath(sectionArchivePath, imageRef);
      if (!imageArchivePath) return null;
      const rawBlob = await opened.archive.getBlob(imageArchivePath);
      if (
        timedOut ||
        !(rawBlob instanceof Blob) ||
        rawBlob.size <= 0 ||
        rawBlob.size > MAX_COVER_UPLOAD_BYTES
      ) {
        return null;
      }
      const coverBytes = new Uint8Array(await rawBlob.arrayBuffer());
      if (timedOut) return null;
      const safeBlob = createSafeCoverBlob(coverBytes);
      if (!safeBlob) return null;
      return await resizeImageSourceToCoverDataUrl(safeBlob);
    } catch {
      return null;
    }
  })();

  try {
    return await Promise.race([workPromise, timeoutPromise]);
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
    teardown();
  }
}

async function extractPdfCoverDataUrl(
  bytes: Uint8Array,
  timeoutMs: number,
): Promise<string | null> {
  let loadingTask: { destroy: () => Promise<void>; promise: Promise<PDFDocumentProxy> } | null = null;
  let renderTask: RenderTask | null = null;
  let tornDown = false;
  let timedOut = false;

  const teardown = () => {
    if (tornDown) return;
    tornDown = true;
    if (renderTask) {
      try {
        renderTask.cancel();
      } catch {
        // Ignore cancel errors
      }
      renderTask = null;
    }
    if (loadingTask) {
      const taskToDestroy = loadingTask;
      loadingTask = null;
      void taskToDestroy.destroy().catch(() => undefined);
    }
  };

  let timerId: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<null>((resolve) => {
    timerId = setTimeout(() => {
      timedOut = true;
      teardown();
      resolve(null);
    }, timeoutMs);
  });

  const workPromise = (async (): Promise<string | null> => {
    try {
      const pdfjs = await import("pdfjs-dist");
      if (timedOut) return null;
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        "pdfjs-dist/build/pdf.worker.min.mjs",
        import.meta.url,
      ).toString();
      const task = pdfjs.getDocument({ data: bytes.slice() });
      loadingTask = task;
      const doc = await task.promise;
      if (timedOut) {
        teardown();
        return null;
      }
      const page = await doc.getPage(1);
      if (timedOut) return null;
      const vp1 = page.getViewport({ scale: 1 });
      const scale = computePdfCoverScale(vp1.width, vp1.height);
      if (scale <= 0) return null;
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.min(MAX_PDF_COVER_CANVAS_PX, Math.round(viewport.width)));
      canvas.height = Math.max(1, Math.min(MAX_PDF_COVER_CANVAS_PX, Math.round(viewport.height)));
      const ctx = canvas.getContext("2d");
      if (!ctx || timedOut) return null;
      const activeRender = page.render({ canvas, canvasContext: ctx, viewport });
      renderTask = activeRender;
      await activeRender.promise;
      renderTask = null;
      if (timedOut) return null;
      return resizeCanvasToCoverDataUrl(canvas);
    } catch {
      return null;
    }
  })();

  try {
    return await Promise.race([workPromise, timeoutPromise]);
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
    teardown();
  }
}

export async function extractBookCoverDataUrl(
  bytes: Uint8Array,
  sourceKind: "epub" | "pdf",
  timeoutMs: number = COVER_EXTRACT_TIMEOUT_MS,
): Promise<string | null> {
  if (bytes.byteLength === 0) return null;
  if (sourceKind === "epub") {
    return extractEpubCoverDataUrl(bytes, timeoutMs);
  }
  return extractPdfCoverDataUrl(bytes, timeoutMs);
}
