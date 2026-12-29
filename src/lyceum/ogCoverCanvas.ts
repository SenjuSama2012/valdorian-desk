export type OgCoverSwatch = {
  id: string;
  label: string;
  bg: string;
  fg: string;
  accent: string;
  muted: string;
};

export const OG_COVER_SWATCHES: readonly OgCoverSwatch[] = [
  { id: "obsidian", label: "Obsidian", bg: "#111318", fg: "#f4f4f5", accent: "#6366f1", muted: "#a1a1aa" },
  { id: "parchment", label: "Parchment", bg: "#f8f6f1", fg: "#1c1917", accent: "#9a3412", muted: "#57534e" },
  { id: "slate", label: "Slate", bg: "#0f172a", fg: "#f1f5f9", accent: "#38bdf8", muted: "#94a3b8" },
  { id: "forest", label: "Forest", bg: "#0c1914", fg: "#ecfdf5", accent: "#34d399", muted: "#86efac" },
];

export function renderOgCoverCanvas(
  canvas: HTMLCanvasElement,
  options: {
    title: string;
    subtitle: string;
    author: string;
    swatch: OgCoverSwatch;
  },
): void {
  const width = 1200;
  const height = 630;
  const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.style.width = "100%";
  canvas.style.height = "auto";

  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const { swatch } = options;
  ctx.fillStyle = swatch.bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle geometric accent bar
  ctx.fillStyle = swatch.accent;
  ctx.fillRect(72, 78, 96, 8);

  // Subtle frame border
  ctx.strokeStyle = swatch.muted;
  ctx.globalAlpha = 0.25;
  ctx.lineWidth = 2;
  ctx.strokeRect(36, 36, width - 72, height - 72);
  ctx.globalAlpha = 1;

  // Title wrapping
  ctx.fillStyle = swatch.fg;
  ctx.font = "700 60px system-ui, -apple-system, sans-serif";
  const words = (options.title.trim() || "Untitled").split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width > width - 144 && line) {
      lines.push(line);
      line = word;
      if (lines.length === 3) break;
    } else {
      line = candidate;
    }
  }
  if (line && lines.length < 3) lines.push(line);

  let y = 180;
  for (const ln of lines) {
    ctx.fillText(ln, 72, y);
    y += 74;
  }

  // Subtitle
  if (options.subtitle.trim()) {
    ctx.fillStyle = swatch.muted;
    ctx.font = "400 28px Georgia, serif";
    ctx.fillText(options.subtitle.trim().slice(0, 90), 72, Math.min(460, y + 26));
  }

  // Author footer
  if (options.author.trim()) {
    ctx.fillStyle = swatch.fg;
    ctx.font = "600 24px system-ui, -apple-system, sans-serif";
    ctx.fillText(options.author.trim().slice(0, 60), 72, height - 78);
  }
}

export function canvasToPngArrayBuffer(canvas: HTMLCanvasElement): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Could not encode PNG cover image."));
        return;
      }
      blob.arrayBuffer().then(resolve, reject);
    }, "image/png");
  });
}
