import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import type { PaintId } from "@/look";

export function isCustodesSkin(paint: PaintId): boolean {
  return paint === "custodes";
}

/**
 * Bold double-headed Imperial Aquila + Guardian Spear crest for the expanded Custodes sidebar header.
 */
export function CustodesCrest({ className = "h-8 w-16 shrink-0" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 96 42"
      fill="none"
      aria-hidden="true"
    >
      {/* Left multi-tiered eagle wing */}
      <path
        d="M2 7 L34 15 L32 19.5 L7 13 Z M7 15.5 L32.5 21 L31 25 L12 20.5 Z M13 22.8 L31.5 26.5 L30.5 30 L18.5 27.5 Z M21 29.5 L32 31.5 L31.5 34.5 L25 33 Z"
        fill="currentColor"
      />
      {/* Right multi-tiered eagle wing */}
      <path
        d="M94 7 L62 15 L64 19.5 L89 13 Z M89 15.5 L63.5 21 L65 25 L84 20.5 Z M83 22.8 L64.5 26.5 L65.5 30 L77.5 27.5 Z M75 29.5 L64 31.5 L64.5 34.5 L71 33 Z"
        fill="currentColor"
      />
      {/* Twin eagle heads */}
      <path
        d="M44 13 L39 8.5 L35.5 10.5 L39.5 12.5 L38 15.5 L44 17 Z"
        fill="currentColor"
      />
      <path
        d="M52 13 L57 8.5 L60.5 10.5 L56.5 12.5 L58 15.5 L52 17 Z"
        fill="currentColor"
      />
      {/* Central Guardian Spear & chest shield */}
      <path d="M48 2 L51.5 12 L48 14.5 L44.5 12 Z" fill="currentColor" />
      <path d="M41.5 16.5 H54.5 L52 32 L48 39 L44 32 Z" fill="currentColor" />
      <path d="M48 18 V35" stroke="var(--desk-bg)" strokeWidth="1.4" />
      <circle cx="48" cy="24" r="2.2" fill="var(--desk-bg)" />
      {/* Tail feathers */}
      <path d="M42.5 34 L38 39.5 L44.5 37.5 Z M53.5 34 L58 39.5 L51.5 37.5 Z" fill="currentColor" opacity="0.85" />
    </svg>
  );
}

/**
 * Wide winged Aquila & Guardian Spear ornament flanking the engraved room masthead.
 */
export function CustodesMastheadWing({
  side,
  className = "h-5 w-24 shrink-0",
}: {
  side: "left" | "right";
  className?: string;
}) {
  return (
    <svg
      className={`${className} ${side === "right" ? "-scale-x-100" : ""}`}
      viewBox="0 0 112 24"
      fill="none"
      aria-hidden="true"
    >
      {/* Spear shaft & tip pointing outward */}
      <path d="M2 12 L16 8.5 L14 12 L16 15.5 Z" fill="currentColor" />
      <path d="M14 12 H66" stroke="currentColor" strokeWidth="1.5" />
      <path d="M26 9.5 L31 12 L26 14.5 L21 12 Z" fill="currentColor" opacity="0.85" />
      <path d="M48 9.5 L53 12 L48 14.5 L43 12 Z" fill="currentColor" opacity="0.7" />
      {/* Sweeping eagle wing beside the room title */}
      <path
        d="M62 4 L106 9.5 L103 13 L68 9.2 Z M68 11 L103 14.5 L100 17.5 L73 14.8 Z M75 16.2 L99 18.8 L96 21.2 L80 19.5 Z"
        fill="currentColor"
      />
      {/* Inner laurel/head accent */}
      <path d="M107 6 L111 10 L107 12 L105 9 Z" fill="currentColor" />
    </svg>
  );
}

/**
 * Bold, filled/engraved Custodes heraldic sidebar icons (richer than wireframe outlines).
 */
function CustodesHomeIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 2 L20.5 5.6 V12.4 C20.5 17.2 16.8 20.8 12 22.2 C7.2 20.8 3.5 17.2 3.5 12.4 V5.6 Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path d="M6.8 10.5 L12 12.2 L17.2 10.5 L16 13.2 L12 14.2 L8 13.2 Z" fill="currentColor" />
      <path d="M12 6.5 V18" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function CustodesVigilIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 1.8 L16 9.2 L12 7.8 L8 9.2 Z" fill="currentColor" />
      <path d="M12 7.5 V22.2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M7.5 11.8 H16.5 L15 14 H9 Z" fill="currentColor" />
      <path d="M9.5 17.5 L12 15.2 L14.5 17.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CustodesStrategiumIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 3.5 H20" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path
        d="M6.5 4 V20.5 L12 16.8 L17.5 20.5 V4 Z"
        fill="currentColor"
        fillOpacity="0.24"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path d="M9 8.8 L12 11.2 L15 8.8 L14.2 11.5 L12 13 L9.8 11.5 Z" fill="currentColor" />
    </svg>
  );
}

function CustodesChronariumIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5.5 3 H18.5 M5.5 21 H18.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path
        d="M7.5 3.5 V6.8 C7.5 9.4 11.5 11.2 12 12 C11.5 12.8 7.5 14.6 7.5 17.2 V20.5 H16.5 V17.2 C16.5 14.6 12.5 12.8 12 12 C12.5 11.2 16.5 9.4 16.5 6.8 V3.5 Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M9.5 18.2 H14.5 L12 15.2 Z" fill="currentColor" />
    </svg>
  );
}

function CustodesAthenaeumIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M3 6.2 C5.8 4.8 9.4 4.8 12 6.8 C14.6 4.8 18.2 4.8 21 6.2 V18.8 C18.2 17.4 14.6 17.4 12 19.2 C9.4 17.4 5.8 17.4 3 18.8 Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path d="M12 6.8 V19.2" stroke="currentColor" strokeWidth="1.7" />
      <path d="M6.5 10 H9.5 M14.5 10 H17.5 M6.5 13.2 H9.5 M14.5 13.2 H17.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function CustodesScriptoriumIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 2 L16.2 11.8 L12 21.2 L7.8 11.8 Z"
        fill="currentColor"
        fillOpacity="0.26"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="13.5" r="1.5" fill="currentColor" />
      <path d="M12 15 V20.8 M5.5 21.2 H18.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function CustodesConclaveIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="2.6" fill="currentColor" />
      <path d="M7.5 16.5 A6.5 6.5 0 0 1 7.5 7.5 M16.5 7.5 A6.5 6.5 0 0 1 16.5 16.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M4.2 19 A10.8 10.8 0 0 1 4.2 5 M19.8 5 A10.8 10.8 0 0 1 19.8 19" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M12 14.6 V21.2 M8.5 21.2 H15.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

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
  if (!isCustodesSkin(paint)) {
    return <Fallback className={className} strokeWidth={1.5} aria-hidden="true" />;
  }
  switch (roomId) {
    case "home":
      return <CustodesHomeIcon className={className} />;
    case "focus":
      return <CustodesVigilIcon className={className} />;
    case "boards":
      return <CustodesStrategiumIcon className={className} />;
    case "calendar":
      return <CustodesChronariumIcon className={className} />;
    case "library":
      return <CustodesAthenaeumIcon className={className} />;
    case "writing-desk":
      return <CustodesScriptoriumIcon className={className} />;
    case "chat":
      return <CustodesConclaveIcon className={className} />;
    default:
      return <Fallback className={className} strokeWidth={1.5} aria-hidden="true" />;
  }
}

/**
 * Grand engraved golden Aquila & Guardian Spear horizontal divider. Renders null on non-Custodes paints.
 */
export function FactionDivider({
  paint,
  className = "",
}: {
  paint: PaintId;
  className?: string;
}) {
  if (!isCustodesSkin(paint)) {
    return null;
  }
  return (
    <div
      className={`pointer-events-none flex w-full items-center gap-3 text-[var(--desk-gold)] select-none ${className}`}
      aria-hidden="true"
    >
      <span className="h-[1.5px] flex-1 bg-gradient-to-r from-transparent via-[var(--desk-gold-soft)] to-[var(--desk-gold)]" />
      <svg className="h-5 w-24 shrink-0" viewBox="0 0 96 20" fill="none">
        <path d="M2 10 L9 7.5 L16 10 L9 12.5 Z" fill="currentColor" opacity="0.75" />
        <path d="M80 10 L87 7.5 L94 10 L87 12.5 Z" fill="currentColor" opacity="0.75" />
        <path d="M20 5 L42 9.5 L41 12.5 L24 9.5 Z M26 11.5 L41.5 13.5 L41 15.8 L30 14 Z" fill="currentColor" />
        <path d="M76 5 L54 9.5 L55 12.5 L72 9.5 Z M70 11.5 L54.5 13.5 L55 15.8 L66 14 Z" fill="currentColor" />
        <path d="M48 2 L51.2 10 L48 18 L44.8 10 Z" fill="currentColor" />
      </svg>
      <span className="h-[1.5px] flex-1 bg-gradient-to-l from-transparent via-[var(--desk-gold-soft)] to-[var(--desk-gold)]" />
    </div>
  );
}

/**
 * Bold 20x20 baroque filigree corner brackets with rivets & scrollwork.
 * Drop inside any `relative` landmark (<section>, <aside>, <div>) without altering layout or ARIA.
 */
export function FactionCorners({ paint }: { paint: PaintId }) {
  if (!isCustodesSkin(paint)) {
    return null;
  }
  const outerBracket = "M1.5 18 V4.5 C1.5 2.5 2.5 1.5 4.5 1.5 H18";
  const innerScroll = "M4.8 13.5 V5.8 C4.8 5.2 5.2 4.8 5.8 4.8 H13.5 M7.8 9.2 V7.8 H9.2";
  return (
    <>
      <svg
        className="pointer-events-none absolute top-1 left-1 z-10 h-5 w-5 text-[var(--desk-gold)] opacity-85"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={outerBracket} strokeWidth="1.5" />
        <path d={innerScroll} strokeWidth="1.05" opacity="0.78" />
        <rect x="2.4" y="2.4" width="2" height="2" fill="currentColor" stroke="none" />
      </svg>
      <svg
        className="pointer-events-none absolute top-1 right-1 z-10 h-5 w-5 rotate-90 text-[var(--desk-gold)] opacity-85"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={outerBracket} strokeWidth="1.5" />
        <path d={innerScroll} strokeWidth="1.05" opacity="0.78" />
        <rect x="2.4" y="2.4" width="2" height="2" fill="currentColor" stroke="none" />
      </svg>
      <svg
        className="pointer-events-none absolute bottom-1 left-1 z-10 h-5 w-5 -rotate-90 text-[var(--desk-gold)] opacity-85"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={outerBracket} strokeWidth="1.5" />
        <path d={innerScroll} strokeWidth="1.05" opacity="0.78" />
        <rect x="2.4" y="2.4" width="2" height="2" fill="currentColor" stroke="none" />
      </svg>
      <svg
        className="pointer-events-none absolute right-1 bottom-1 z-10 h-5 w-5 rotate-180 text-[var(--desk-gold)] opacity-85"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={outerBracket} strokeWidth="1.5" />
        <path d={innerScroll} strokeWidth="1.05" opacity="0.78" />
        <rect x="2.4" y="2.4" width="2" height="2" fill="currentColor" stroke="none" />
      </svg>
    </>
  );
}

/**
 * Convenience container that adds Custodes filigree corners + bevelled double-hairline when active.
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
  if (!isCustodesSkin(paint)) {
    return <div className={className}>{children}</div>;
  }
  return (
    <div className={`relative custodes-framed ${className}`}>
      <FactionCorners paint={paint} />
      {children}
    </div>
  );
}

/**
 * Sculpted wax-seal medallion classes for interactive priority buttons (CardPickers.tsx)
 * or static seals. Returns empty string when not on Custodes paint.
 */
export function factionSealClassName(paint: PaintId): string {
  if (!isCustodesSkin(paint)) {
    return "";
  }
  return "custodes-seal border-[var(--desk-cloth-border)] bg-[var(--desk-cloth)] text-[var(--desk-cloth-ink)]";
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
  const sealClass = factionSealClassName(paint);
  if (sealClass.length === 0) {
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
      className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold tracking-tight ${sealClass} ${className}`}
    >
      {label}
    </span>
  );
}
