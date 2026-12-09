const MAX_COVER_WIDTH = 240;
const MAX_COVER_HEIGHT = 360;
const MAX_COVER_DATA_URL_LENGTH = 190_000;

export function resizeCanvasToCoverDataUrl(sourceCanvas: HTMLCanvasElement): string | null {
  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;
  if (srcW <= 0 || srcH <= 0) return null;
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
    if (srcW <= 0 || srcH <= 0) return null;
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
