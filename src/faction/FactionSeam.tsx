import { useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import type { CoatSeat } from "@/coats";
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
 * Dispatches the active flagship faction's sidebar crest, or renders null on non-flagship paints.
 */
export function FactionCrest({
  paint,
  className,
}: {
  paint: PaintId;
  className?: string;
}) {
  const manifest = getFactionManifest(paint);
  if (!manifest) {
    return null;
  }
  const Crest = manifest.Crest;
  return <Crest className={className} />;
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
 * Convenience container that adds faction corners + framed surface class when a flagship skin is active.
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
  const factionFrameClass =
    manifest.id === "custodes"
      ? "faction-framed custodes-framed"
      : `faction-framed ${manifest.id}-framed`;
  return (
    <div className={`relative ${factionFrameClass} ${className}`}>
      <FactionCorners paint={paint} />
      {children}
    </div>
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
  let shapeClass = "rounded-full";
  switch (manifest.geometry.sealShape) {
    case "wax-medallion":
      shapeClass = "rounded-full";
      break;
    case "silent-brooch":
      shapeClass = "rounded-full";
      break;
    case "hex-engram":
      shapeClass = "rounded-none";
      break;
    case "reliquary-shield":
      shapeClass = "rounded-t-[5px] rounded-b-[2px]";
      break;
    case "octagonal-oath":
      shapeClass = "rounded-[2px]";
      break;
    case "brass-cog":
      shapeClass = "rounded-[2px]";
      break;
    case "maltese-iron-seal":
      shapeClass = "rounded-[1px]";
      break;
    case "spiritstone-cabochon":
      shapeClass = "rounded-full";
      break;
    case "blood-drop-chalice":
      shapeClass = "rounded-t-[4px] rounded-b-full";
      break;
    case "iron-hex-rivet":
      shapeClass = "rounded-none";
      break;
    case "obsidian-shard":
      shapeClass = "rounded-[1px]";
      break;
    case "brass-fang":
      shapeClass = "rounded-[2px]";
      break;
    case "fractured-cog":
      shapeClass = "rounded-none";
      break;
    case "prospero-sigil":
      shapeClass = "rounded-[4px]";
      break;
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center border px-2 py-0.5 font-mono text-[10px] font-bold tracking-tight ${shapeClass} ${sealClass} ${className}`}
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

  const shape = manifest.geometry.bookmarkShape;
  return (
    <span
      className={`inline-flex items-center justify-center text-[var(--desk-ornament,var(--desk-gold))] opacity-80 select-none ${className}`}
      aria-hidden="true"
    >
      {shape === "forked-pennant" && (
        <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
          <circle cx="7" cy="4.2" r="2.8" fill="var(--desk-cloth)" stroke="currentColor" strokeWidth="1.2" />
          <path d="M4.6 6.8 V15 L7 12.6 L9.4 15 V6.8" stroke="currentColor" strokeWidth="1.2" fill="currentColor" fillOpacity="0.22" strokeLinejoin="round" />
        </svg>
      )}
      {shape === "gauss-conduit" && (
        <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
          <polygon points="7,1.2 11.5,5.2 7,9.2 2.5,5.2" fill="currentColor" fillOpacity="0.28" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="miter" />
          <path d="M7 9.2 V14.8 M4.5 12.5 L7 14.8 L9.5 12.5" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="miter" />
        </svg>
      )}
      {shape === "lancet-ribbon" && (
        <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
          <path d="M3 5 C3 2.8 5 1.5 7 1.2 C9 1.5 11 2.8 11 5 V14.8 L7 12.4 L3 14.8 Z" fill="var(--desk-cloth)" fillOpacity="0.85" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M7 4.2 V9.4 M5 6.8 H9" stroke="var(--desk-cloth-ink)" strokeWidth="1.1" strokeLinecap="round" />
        </svg>
      )}
      {shape === "hooded-tabard" && (
        <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
          <path d="M3 1.5 H11 V11.5 L7 14.8 L3 11.5 Z" fill="var(--desk-cloth)" fillOpacity="0.85" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="miter" />
          <path d="M7 3.8 V10.6 M5 6 H9" stroke="var(--desk-cloth-ink)" strokeWidth="1.15" />
        </svg>
      )}
      {shape === "cogitator-tape" && (
        <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
          <path d="M3 1.5 H11 V14.5 L9 12.8 L7 14.5 L5 12.8 L3 14.5 Z" fill="var(--desk-cloth)" fillOpacity="0.85" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="miter" />
          <rect x="5.5" y="4" width="3" height="1.6" fill="var(--desk-cloth-ink)" />
          <rect x="5.5" y="7.2" width="3" height="1.6" fill="var(--desk-cloth-ink)" />
        </svg>
      )}
      {shape === "iron-oath-banner" && (
        <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
          <path d="M2.5 1.5 H11.5 V14.8 L7 12.2 L2.5 14.8 Z" fill="var(--desk-cloth)" fillOpacity="0.9" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="miter" />
          <path d="M5.2 4.5 L7 6.8 L8.8 4.5 H5.2 Z M5.2 10.2 L7 7.9 L8.8 10.2 H5.2 Z M4.2 5.8 L6.2 7.3 L4.2 8.8 V5.8 Z M9.8 5.8 L7.8 7.3 L9.8 8.8 V5.8 Z" fill="var(--desk-cloth-ink)" />
        </svg>
      )}
      {shape === "spiritstone-ribbon" && (
        <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
          <path d="M7 1.2 C9.8 3.6 10.8 6.8 10.4 10.2 L7 14.8 L3.6 10.2 C3.2 6.8 4.2 3.6 7 1.2 Z" fill="var(--desk-cloth)" fillOpacity="0.85" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          <ellipse cx="7" cy="7.2" rx="1.8" ry="3" fill="var(--desk-cloth-ink)" />
        </svg>
      )}
      {shape === "crimson-stole" && (
        <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
          <path d="M3 1.5 H11 V14.8 L7 12.4 L3 14.8 Z" fill="var(--desk-cloth)" fillOpacity="0.9" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M7 3.8 C8.5 6.2 9 7.6 9 8.6 C9 9.7 8.1 10.6 7 10.6 C5.9 10.6 5 9.7 5 8.6 C5 7.6 5.5 6.2 7 3.8 Z" fill="var(--desk-cloth-ink)" />
        </svg>
      )}
      {shape === "null-pennant" && (
        <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
          <path d="M3 1.5 H11 V14.8 L7 12.2 L3 14.8 Z" fill="var(--desk-cloth)" fillOpacity="0.9" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="7" cy="6.6" r="2.2" stroke="var(--desk-cloth-ink)" strokeWidth="1.1" />
          <path d="M5.2 8.4 L8.8 4.8" stroke="var(--desk-cloth-ink)" strokeWidth="1.1" />
        </svg>
      )}
      {shape === "bionic-plate" && (
        <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
          <path d="M2.5 1.5 H11.5 V12.5 L7 15 L2.5 12.5 Z" fill="var(--desk-cloth)" fillOpacity="0.9" stroke="currentColor" strokeWidth="1.2" />
          <rect x="5" y="4.5" width="4" height="4" stroke="var(--desk-cloth-ink)" strokeWidth="1.1" />
        </svg>
      )}
      {shape === "splinter-blade" && (
        <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
          <path d="M7 1.2 L11.5 7 L7 15 L2.5 7 Z" fill="var(--desk-cloth)" fillOpacity="0.9" stroke="currentColor" strokeWidth="1.2" />
          <path d="M7 4.2 L8.8 7.2 L7 10.8 L5.2 7.2 Z" fill="var(--desk-cloth-ink)" />
        </svg>
      )}
      {shape === "chain-tassel" && (
        <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
          <path d="M2.5 1.5 H11.5 V14.8 L9 12.6 L7 14.8 L5 12.6 L2.5 14.8 Z" fill="var(--desk-cloth)" fillOpacity="0.9" stroke="currentColor" strokeWidth="1.2" />
          <path d="M4.5 6 L6.2 8 L7.8 6 L9.5 8" stroke="var(--desk-cloth-ink)" strokeWidth="1.2" />
        </svg>
      )}
      {shape === "scrapcode-ribbon" && (
        <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
          <path d="M3 1.5 H11 V14.5 L7 11.8 L3 14.5 Z" fill="var(--desk-cloth)" fillOpacity="0.9" stroke="currentColor" strokeWidth="1.2" />
          <path d="M4.5 6.5 L6.5 4.5 L7.8 8.5 L9.5 6.5" stroke="var(--desk-cloth-ink)" strokeWidth="1.15" />
        </svg>
      )}
      {shape === "scarab-cartouche" && (
        <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
          <path d="M3 3.5 C3 2 4.8 1.5 7 1.5 C9.2 1.5 11 2 11 3.5 V14.5 L7 12.2 L3 14.5 Z" fill="var(--desk-cloth)" fillOpacity="0.9" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="7" cy="6.8" r="2" stroke="var(--desk-cloth-ink)" strokeWidth="1.1" />
          <path d="M7 3.8 V9.8 M4.8 6.8 H9.2" stroke="var(--desk-cloth-ink)" strokeWidth="1" />
        </svg>
      )}
    </span>
  );
}

/**
 * Low-opacity (<= 0.05) atmospheric per-room crest watermark (#82) for flagship headers and empty states.
 */
export function FactionWatermark({
  paint,
  roomId,
  className = "pointer-events-none absolute top-2 right-3 z-0 h-32 w-32 select-none text-[var(--desk-ornament,var(--desk-gold))] opacity-[0.04] dark:opacity-[0.05]",
}: {
  paint: PaintId;
  roomId?: string;
  className?: string;
}) {
  const manifest = getFactionManifest(paint);
  if (!manifest) {
    return null;
  }
  const Watermark = manifest.Watermark;
  return <Watermark roomId={roomId} className={className} />;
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
