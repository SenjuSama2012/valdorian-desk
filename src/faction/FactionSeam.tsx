import { useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import type { CoatSeat } from "@/coats";
import { DeskFrame } from "@/components/DeskFrame";
import { assetUrl, getCrestEntry } from "@/lib/assetManifest";
import type { PaintId } from "@/look";
import { getFactionEpigraphList, getRotatedFactionEpigraph } from "./epigraphs";
import { CustodesCrest, CustodesMastheadWing } from "./packs/custodes";
import { getFactionManifest, hasFactionSkin } from "./registry";

export { hasFactionSkin, CustodesCrest, CustodesMastheadWing };

export function isCustodesSkin(paint: PaintId): boolean {
  return paint === "custodes";
}

function isCoatSeat(roomId: string): roomId is CoatSeat {
  switch (roomId) {
    case "home":
    case "focus":
    case "boards":
    case "writing-desk":
    case "library":
    case "chat":
    case "calendar":
      return true;
    default:
      return false;
  }
}

/**
 * Dispatches the active flagship faction's embossed raster `.webp` crest medallion
 * (with graceful typographic monogram fallback on image error), or null on non-faction paints.
 */
export function FactionCrest({
  paint,
  className = "h-8 w-8 shrink-0",
}: {
  paint: PaintId;
  className?: string;
}) {
  const manifest = getFactionManifest(paint);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (!manifest) {
    return null;
  }
  const crestEntry = getCrestEntry(manifest.crestAssetId);
  const url = crestEntry ? assetUrl(crestEntry.path) : "";
  if (url && failedUrl !== url) {
    return (
      <img
        src={url}
        alt=""
        aria-hidden="true"
        className={`rounded-full object-contain select-none ${className}`}
        onError={() => setFailedUrl(url)}
      />
    );
  }
  const monogram = manifest.label
    .split(/\s+/)
    .map((w) => w[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center justify-center rounded-full border border-[var(--desk-ornament,var(--desk-border))] bg-[var(--desk-surface-2)] font-mono text-[10px] font-bold text-[var(--desk-ornament,var(--desk-ink))] ${className}`}
    >
      {monogram}
    </span>
  );
}

/**
 * Dispatches the active flagship faction's masthead flanking ornament, or renders null.
 */
export function FactionMastheadOrnament({
  paint,
  side,
  className,
}: {
  paint: PaintId;
  side: "left" | "right";
  className?: string;
}) {
  const manifest = getFactionManifest(paint);
  if (!manifest) {
    return null;
  }
  const Ornament = manifest.MastheadOrnament;
  return <Ornament side={side} className={className} />;
}

/**
 * Dispatches bespoke heraldic room icons for flagship faction skins; falls back to Lucide icons otherwise.
 */
export function FactionRoomIcon({
  roomId,
  paint,
  fallback: Fallback,
  className,
}: {
  roomId: string;
  paint: PaintId;
  fallback: LucideIcon;
  className?: string;
}) {
  const manifest = getFactionManifest(paint);
  if (!manifest || !isCoatSeat(roomId)) {
    return <Fallback className={className} strokeWidth={1.5} aria-hidden="true" />;
  }
  const Icon = manifest.roomIcons[roomId];
  return <Icon className={className} />;
}

/**
 * Horizontal ornament divider dispatched by the active flagship faction manifest.
 */
export function FactionDivider({
  paint,
  className = "",
}: {
  paint: PaintId;
  className?: string;
}) {
  const manifest = getFactionManifest(paint);
  if (!manifest) {
    return null;
  }
  const Divider = manifest.Divider;
  return <Divider className={className} />;
}

/**
 * Corner brackets dispatched by the active flagship faction manifest.
 * Drop inside any `relative` landmark (<section>, <aside>, <div>) without altering layout or ARIA.
 */
export function FactionCorners({ paint }: { paint: PaintId }) {
  const manifest = getFactionManifest(paint);
  if (!manifest) {
    return null;
  }
  const Corners = manifest.Corners;
  return <Corners />;
}

/**
 * Convenience container delegating framed surfaces to `<DeskFrame>` using the active
 * faction manifest's `frameId` and `patinaMaterial`.
 */
export function FactionFrame({
  paint,
  className = "",
  children,
}: {
  paint: PaintId;
  className?: string;
  children: ReactNode;
}) {
  const manifest = getFactionManifest(paint);
  if (!manifest) {
    return <div className={className}>{children}</div>;
  }
  return (
    <DeskFrame
      frameId={manifest.frameId}
      patinaMaterial={manifest.patinaMaterial}
      variant="panel"
      className={className}
    >
      <FactionCorners paint={paint} />
      {children}
    </DeskFrame>
  );
}

/**
 * Faction seal classes for interactive priority buttons (CardPickers.tsx) or static seals.
 * Returns empty string on non-flagship / quiet paints.
 */
export function factionSealClassName(paint: PaintId): string {
  const manifest = getFactionManifest(paint);
  if (!manifest) {
    return "";
  }
  const specificClass = manifest.id === "custodes" ? "custodes-seal" : `${manifest.id}-seal`;
  return `faction-seal ${specificClass} border-[var(--desk-cloth-border)] bg-[var(--desk-cloth)] text-[var(--desk-cloth-ink)]`;
}

export function FactionSeal({
  paint,
  label,
  className = "",
}: {
  paint: PaintId;
  label: string;
  className?: string;
}) {
  const manifest = getFactionManifest(paint);
  const sealClass = factionSealClassName(paint);
  if (!manifest || sealClass.length === 0) {
    return (
      <span
        className={`inline-flex shrink-0 items-center rounded bg-primary/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary ${className}`}
      >
        {label}
      </span>
    );
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center border px-2 py-0.5 font-mono text-[10px] font-bold tracking-tight ${manifest.sealClass} ${sealClass} ${className}`}
    >
      {label}
    </span>
  );
}

/**
 * Compact 14px-wide heraldic ribbon / bookmark glyph (#71) for high-priority (P1-P9) or pinned cards.
 * Anchors cleanly at bottom-right by default so it never collides with top-right PriorityEntry or titles.
 */
export function FactionBookmark({
  paint,
  priority = null,
  pinned = false,
  className = "pointer-events-none absolute right-2 bottom-1.5 z-10",
}: {
  paint: PaintId;
  priority?: number | null;
  pinned?: boolean;
  className?: string;
}) {
  const manifest = getFactionManifest(paint);
  const qualifies = pinned || (priority !== null && priority <= 9);
  if (!manifest || !qualifies) {
    return null;
  }

  const Bookmark = manifest.Bookmark;
  return (
    <span
      className={`inline-flex items-center justify-center text-[var(--desk-ornament,var(--desk-gold))] opacity-80 select-none ${className}`}
      aria-hidden="true"
    >
      <Bookmark />
    </span>
  );
}

/**
 * Low-opacity (<= 0.06) atmospheric raster crest watermark for flagship headers and empty states.
 */
export function FactionWatermark({
  paint,
  className = "pointer-events-none absolute top-2 right-3 z-0 h-32 w-32 select-none opacity-[0.06]",
}: {
  paint: PaintId;
  roomId?: string;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const manifest = getFactionManifest(paint);
  if (!manifest) {
    return null;
  }
  const crestEntry = getCrestEntry(manifest.crestAssetId);
  const url = crestEntry ? assetUrl(crestEntry.path) : "";
  if (!url || failedUrl === url) {
    return null;
  }
  return (
    <img
      src={url}
      alt=""
      aria-hidden="true"
      onError={() => setFailedUrl(url)}
      className={`rounded-full object-contain ${className}`}
    />
  );
}

/**
 * Deterministic daily lore-grounded faction epigraph (#97) with on-demand decree cycling.
 */
export function FactionEpigraph({
  paint,
  dateKey,
  variant = "plaque",
  className = "",
}: {
  paint: PaintId;
  dateKey?: string;
  variant?: "plaque" | "compact";
  className?: string;
}) {
  const [rotation, setRotation] = useState<{ paint: PaintId; offset: number }>({
    paint,
    offset: 0,
  });
  const activeOffset = rotation.paint === paint ? rotation.offset : 0;
  const epigraph = getRotatedFactionEpigraph(paint, activeOffset, dateKey);
  if (!epigraph) {
    return null;
  }
  const total = getFactionEpigraphList(paint).length;
  const handleNext = () => {
    setRotation((prev) => ({
      paint,
      offset: prev.paint === paint ? (prev.offset + 1) % Math.max(total, 1) : 1,
    }));
  };
  if (variant === "compact") {
    return (
      <div
        className={`group/epigraph inline-flex items-baseline gap-1.5 text-xs italic tracking-wide text-[var(--desk-ink-soft)] ${className}`}
      >
        <p className="m-0">&ldquo;{epigraph}&rdquo;</p>
        <button
          type="button"
          onClick={handleNext}
          aria-label="Next faction decree"
          title="Next faction decree"
          className="inline-flex h-4 w-4 shrink-0 translate-y-[1px] items-center justify-center rounded-sm text-[var(--desk-ornament,var(--desk-ink-soft))] opacity-55 transition-opacity hover:opacity-100 focus-visible:opacity-100"
        >
          <svg
            className="h-3 w-3"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M13.5 8a5.5 5.5 0 1 1-1.42-3.68M13.5 3v2.75H10.75"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
    );
  }
  return (
    <div
      className={`group/epigraph mx-auto flex w-full max-w-3xl items-center justify-center gap-3 rounded-[var(--desk-radius)] border-y border-[var(--desk-ornament-soft)] bg-[var(--desk-surface)]/80 px-4 py-2 text-center text-sm text-foreground ${className}`}
      style={{ fontFamily: "var(--desk-font-display-faction)" }}
    >
      <svg
        className="h-2.5 w-2.5 shrink-0 text-[var(--desk-ornament)] opacity-80"
        viewBox="0 0 10 10"
        fill="none"
        aria-hidden="true"
      >
        <polygon points="5,0.5 9.5,5 5,9.5 0.5,5" fill="currentColor" />
      </svg>
      <p className="m-0 italic tracking-wide">&ldquo;{epigraph}&rdquo;</p>
      <svg
        className="h-2.5 w-2.5 shrink-0 text-[var(--desk-ornament)] opacity-80"
        viewBox="0 0 10 10"
        fill="none"
        aria-hidden="true"
      >
        <polygon points="5,0.5 9.5,5 5,9.5 0.5,5" fill="currentColor" />
      </svg>
      <button
        type="button"
        onClick={handleNext}
        aria-label="Next faction decree"
        title="Next faction decree"
        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-[var(--desk-ornament,var(--desk-ink-soft))] opacity-70 transition-opacity hover:opacity-100 focus-visible:opacity-100"
      >
        <svg
          className="h-3.5 w-3.5"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M13.5 8a5.5 5.5 0 1 1-1.42-3.68M13.5 3v2.75H10.75"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    </div>
  );
}
