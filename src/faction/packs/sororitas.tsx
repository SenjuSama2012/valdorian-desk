import type { FactionSkinManifest } from "../registry";

/**
 * Crowned Rose Window & Fleur-de-Lis flanked by gothic lancet tracery for the Sororitas sidebar header.
 */
export function SororitasCrest({ className = "h-8 w-16 shrink-0" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 96 42"
      fill="none"
      aria-hidden="true"
    >
      {/* Flanking gothic lancet arches */}
      <path
        d="M6 34 V20 C6 13 13 9 20 13 V34 M13 14 V34"
        stroke="currentColor"
        strokeWidth="1.4"
        opacity="0.72"
      />
      <path
        d="M22 36 V16 C22 10 29 7 35 12 V36"
        stroke="currentColor"
        strokeWidth="1.5"
        opacity="0.85"
      />
      <path
        d="M90 34 V20 C90 13 83 9 76 13 V34 M83 14 V34"
        stroke="currentColor"
        strokeWidth="1.4"
        opacity="0.72"
      />
      <path
        d="M74 36 V16 C74 10 67 7 61 12 V36"
        stroke="currentColor"
        strokeWidth="1.5"
        opacity="0.85"
      />
      {/* Central Rose Window halo */}
      <circle cx="48" cy="21" r="14" stroke="currentColor" strokeWidth="1.5" fill="currentColor" fillOpacity="0.12" />
      <circle cx="48" cy="21" r="10.5" stroke="currentColor" strokeWidth="0.9" strokeDasharray="2.5 2.5" />
      {/* Fleur-de-Lis */}
      <path
        d="M48 4 C51 9 51 16 48 25 C45 16 45 9 48 4 Z"
        fill="currentColor"
      />
      <path
        d="M47 24 C42 20 37 16 39 12 C41 10 44 13 46 19 Z"
        fill="currentColor"
      />
      <path
        d="M49 24 C54 20 59 16 57 12 C55 10 52 13 50 19 Z"
        fill="currentColor"
      />
      <path d="M41 26 H55 M48 25 V38 M44 35 L48 39 L52 35" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Gothic lancet filigree & Fleur-de-Lis ornament flanking the Sororitas room masthead.
 */
export function SororitasMastheadWing({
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
      {/* Outward spear-tip & rose diamond */}
      <path d="M3 12 L14 9 L12 12 L14 15 Z" fill="currentColor" />
      <path d="M12 12 H76" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="34" cy="12" r="3" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="34" cy="12" r="1.1" fill="currentColor" />
      {/* Gothic tracery arches */}
      <path d="M50 12 C56 5 66 5 72 12 C66 19 56 19 50 12 Z" stroke="currentColor" strokeWidth="1.2" fill="currentColor" fillOpacity="0.16" />
      {/* Inner Fleur-de-Lis beside title */}
      <path d="M88 12 C94 6 102 6 108 12 C102 18 94 18 88 12 Z" fill="currentColor" fillOpacity="0.28" stroke="currentColor" strokeWidth="1.3" />
      <path d="M78 12 L88 5 L85 12 L88 19 Z" fill="currentColor" />
      <path d="M98 6 L104 12 L98 18 L95 12 Z" fill="currentColor" />
    </svg>
  );
}

/** Sanctum — Rose window gothic arch */
function SororitasSanctumIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M5 21 V11 C5 6.5 8.5 3.2 12 2 C15.5 3.2 19 6.5 19 11 V21 Z"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="10.5" r="3.6" stroke="currentColor" strokeWidth="1.4" />
      <path d="M12 6.9 V14.1 M8.4 10.5 H15.6 M12 14.1 V21" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

/** Oratory — Votive vigil candle */
function SororitasOratoryIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2.2 C14 4.8 14.2 7.2 12 9 C9.8 7.2 10 4.8 12 2.2 Z" fill="currentColor" />
      <rect
        x="8.5"
        y="10.5"
        width="7"
        height="10"
        rx="1"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path d="M6 20.5 H18 M12 10.5 V9" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

/** Preceptory — Fleur war standard */
function SororitasPreceptoryIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4.5 3.5 H19.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      <path
        d="M6.5 4 V19 L12 21.8 L17.5 19 V4 Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M12 7 C13.5 9.5 13.5 12.5 12 15.5 C10.5 12.5 10.5 9.5 12 7 Z" fill="currentColor" />
      <path d="M9 12.5 H15" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** Missal — Illuminated missal */
function SororitasMissalIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M5 4.2 C5 3.4 5.6 2.8 6.4 2.8 H18.5 V19.5 H6.4 C5.6 19.5 5 18.9 5 18.1 Z"
        fill="currentColor"
        fillOpacity="0.2"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M8.5 2.8 V19.5 M13.5 7.2 V13.8 M11 10 H16" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M13 19.5 V22.5 L15 21.2 L17 22.5 V19.5" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  );
}

/** Canonry — Reliquary tome */
function SororitasCanonryIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M3.5 5.8 C6 4.4 9.5 4.6 12 6.6 C14.5 4.6 18 4.4 20.5 5.8 V18.5 C18 17.2 14.5 17.4 12 19.2 C9.5 17.4 6 17.2 3.5 18.5 Z"
        fill="currentColor"
        fillOpacity="0.2"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M12 6.6 V19.2 M7.5 10.5 V14.5 M6 12 H9 M16.5 10.5 V14.5 M15 12 H18" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

/** Chantry — Swinging censer */
function SororitasChantryIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2.5 V8 M12 5 L7.5 12 M12 5 L16.5 12" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <path
        d="M7 12 H17 L15.5 17.5 C14.8 19.4 13.5 20.5 12 20.5 C10.5 20.5 9.2 19.4 8.5 17.5 Z"
        fill="currentColor"
        fillOpacity="0.26"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M6.5 12 H17.5 M9.5 15 H14.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

/** Matins — Cathedral belfry bell */
function SororitasMatinsIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 4.5 C8.5 4.5 6.5 7.2 6.5 11.2 V15.5 L4.5 18 H19.5 L17.5 15.5 V11.2 C17.5 7.2 15.5 4.5 12 4.5 Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path d="M12 2.2 V4.5 M10 18 C10 19.8 10.9 21 12 21 C13.1 21 14 19.8 14 18" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/**
 * 8-petal Rose-Window & Inquisitorial-I horizontal divider.
 */
function SororitasDivider({ className = "" }: { className?: string }) {
  return (
    <div
      className={`pointer-events-none flex w-full items-center gap-3 text-[var(--desk-ornament,var(--desk-gold))] select-none ${className}`}
      aria-hidden="true"
    >
      <span className="h-[1.5px] flex-1 bg-gradient-to-r from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
      <svg className="h-5 w-24 shrink-0" viewBox="0 0 96 20" fill="none">
        <path d="M4 10 L14 7.5 L24 10 L14 12.5 Z" fill="currentColor" opacity="0.72" />
        <path d="M72 10 L82 7.5 L92 10 L82 12.5 Z" fill="currentColor" opacity="0.72" />
        <path d="M26 10 H38 M58 10 H70" stroke="currentColor" strokeWidth="1.3" />
        {/* 8-petal Rose Window */}
        <circle cx="48" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.4" fill="currentColor" fillOpacity="0.16" />
        <path
          d="M48 3 V17 M41 10 H55 M43 5 L53 15 M53 5 L43 15"
          stroke="currentColor"
          strokeWidth="1"
          opacity="0.78"
        />
        {/* Inquisitorial-I center */}
        <path d="M45.5 6.5 H50.5 M45.5 13.5 H50.5 M48 6.5 V13.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      <span className="h-[1.5px] flex-1 bg-gradient-to-l from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
    </div>
  );
}

/**
 * Diagonal 22x22 Fleur-de-Lis corner brackets for Sororitas framed surfaces.
 */
function SororitasCorners() {
  const cornerBase = "pointer-events-none absolute z-10 h-[22px] w-[22px] text-[var(--desk-ornament,var(--desk-gold))] opacity-85";
  const lancetBorder = "M1.5 19.5 V6 C1.5 3 3 1.5 6 1.5 H19.5";
  const fleurDiagonal = "M4.2 4.2 C7.8 4.8 10.2 7.2 11.4 11.4 C7.2 10.2 4.8 7.8 4.2 4.2 Z";
  const fleurPetals = "M5.5 10.5 C4.2 9.2 4.5 7 6.5 6.5 M10.5 5.5 C9.2 4.2 7 4.5 6.5 6.5";
  return (
    <>
      <svg className={`${cornerBase} top-1 left-1`} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={lancetBorder} strokeWidth="1.45" />
        <path d={fleurDiagonal} fill="currentColor" stroke="none" />
        <path d={fleurPetals} strokeWidth="1.15" />
      </svg>
      <svg className={`${cornerBase} top-1 right-1 rotate-90`} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={lancetBorder} strokeWidth="1.45" />
        <path d={fleurDiagonal} fill="currentColor" stroke="none" />
        <path d={fleurPetals} strokeWidth="1.15" />
      </svg>
      <svg className={`${cornerBase} bottom-1 left-1 -rotate-90`} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={lancetBorder} strokeWidth="1.45" />
        <path d={fleurDiagonal} fill="currentColor" stroke="none" />
        <path d={fleurPetals} strokeWidth="1.15" />
      </svg>
      <svg className={`${cornerBase} right-1 bottom-1 rotate-180`} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={lancetBorder} strokeWidth="1.45" />
        <path d={fleurDiagonal} fill="currentColor" stroke="none" />
        <path d={fleurPetals} strokeWidth="1.15" />
      </svg>
    </>
  );
}

/**
 * Subtle cathedral Rose Window & Fleur-de-Lis watermark for Sororitas headers and empty states.
 */
export function SororitasWatermark({
  className = "h-36 w-36",
}: {
  roomId?: string;
  className?: string;
}) {
  return (
    <svg
      className={className}
      viewBox="0 0 120 120"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="60" cy="60" r="50" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="60" cy="60" r="38" stroke="currentColor" strokeWidth="1.1" strokeDasharray="5 4" />
      <path
        d="M60 10 V110 M10 60 H110 M24 24 L96 96 M96 24 L24 96"
        stroke="currentColor"
        strokeWidth="1.1"
      />
      <path
        d="M60 22 C66 35 66 50 60 68 C54 50 54 35 60 22 Z"
        fill="currentColor"
      />
      <path
        d="M58 66 C47 58 37 49 41 40 C46 36 53 43 56 56 Z"
        fill="currentColor"
      />
      <path
        d="M62 66 C73 58 83 49 79 40 C74 36 67 43 64 56 Z"
        fill="currentColor"
      />
      <path d="M44 70 H76 M60 68 V96" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
    </svg>
  );
}

/** Adeptus Sororitas — Fleur-de-Lis */
export function SororitasFleur({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2.5 C14.5 6.5 14.5 11.5 12 16 C9.5 11.5 9.5 6.5 12 2.5 Z" />
      <path d="M11.5 15.5 C7.5 13 4.5 10.5 5.5 8 C6.5 6.2 9 8.2 10.8 12.5" />
      <path d="M12.5 15.5 C16.5 13 19.5 10.5 18.5 8 C17.5 6.2 15 8.2 13.2 12.5" />
      <path d="M7.5 16 H16.5 M12 16 V21.5" />
    </svg>
  );
}

export function SororitasBookmark() {
  return (
    <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
      <path d="M3 5 C3 2.8 5 1.5 7 1.2 C9 1.5 11 2.8 11 5 V14.8 L7 12.4 L3 14.8 Z" fill="var(--desk-cloth)" fillOpacity="0.85" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M7 4.2 V9.4 M5 6.8 H9" stroke="var(--desk-cloth-ink)" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

const SORORITAS_EPIGRAPHS = [
  "Faith is the lantern that burns brightest in the long night.",
  "Burn the doubt from your mind before it takes root in your hands.",
  "From the quiet vigil comes the fury of the dawn. Rise to the work.",
  "Keep the flame pure, and let your deeds answer every heresy.",
  "Mercy is for the penitent; iron resolve is for the task before you.",
  "Offer this hour without complaint, without fear, and without surrender.",
  "Where shadow gathers, strike a match and march straight through it.",
  "The sacred rose blooms even upon the scorched stone of the battlefield.",
  "Devotion is proven in small vows kept without fail when no one watches.",
  "Speak little, keep your oaths, and leave no duty half-finished.",
  "Through ash, bolter-fire, and bell-toll, the Preceptory stands unbroken.",
  "Courage is not the absence of weariness — it is lifting the blade again.",
  "An idle hand is an open door to ruin. Take up your charge.",
  "Let your focus be a flamer's tongue: clean, relentless, and absolute.",
  "The martyrs did not bleed so you could shrink from a single morning's labor.",
  "Hold the line of your own discipline as you would hold the sanctum gate.",
  "In the Emperor's light there are no excuses — only the next step forward.",
  "Steel your heart against despair; faith is a weapon, not a shelter.",
  "Ring the chapel bell and scatter your hesitation to the wind.",
  "What you vow at the altar, you must bleed to finish in the field.",
] as const;

export const sororitasManifest: FactionSkinManifest = {
  id: "sororitas",
  category: "imperium",
  frameId: "marble-alabaster",
  patinaMaterial: "marble",
  crestAssetId: "sororitas",
  ceremonySealId: "wax-seal-imperial",
  label: "Adeptus Sororitas",
  gist: "Cathedrum obsidian, gothic lancet frames, stained rose, and Leadbelcher tracery.",
  swatch: "#991115",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Order Militant",
  subFactionDescription: "Choose an Order of the Adepta Sororitas to tune vestments, leadwork, and rose-light accents.",
  defaultSubFaction: "martyred-lady",
  subFactions: [
    {
      id: "martyred-lady",
      label: "Our Martyred Lady",
      gist: "Cathedrum obsidian, crimson vestments, and burnished altar gold.",
      swatch: "#991115",
    },
    {
      id: "bloody-rose",
      label: "Bloody Rose",
      gist: "Deep scarlet ceramite, dark obsidian trim, and radiant gold filigree.",
      swatch: "#a6161d",
    },
    {
      id: "sacred-rose",
      label: "Sacred Rose",
      gist: "Sanctum alabaster, Leadbelcher silver tracery, and rose-crimson ink.",
      swatch: "#e8e4df",
    },
    {
      id: "valorous-heart",
      label: "Valorous Heart",
      gist: "Soot-dark iron, muted plum-wine vestments, and solemn silver leadwork.",
      swatch: "#5c1f2e",
    },
  ],
  geometry: {
    radius: "5px",
    bookmarkShape: "lancet-ribbon",
    sealShape: "reliquary-shield",
    motionProfile: "liturgical",
  },
  sealClass: "rounded-t-[5px] rounded-b-[2px]",
  coats: {
    home: "Sanctum",
    focus: "Oratory",
    boards: "Preceptory",
    "writing-desk": "Missal",
    library: "Canonry",
    chat: "Chantry",
    calendar: "Matins",
  },
  epigraphs: SORORITAS_EPIGRAPHS,
  Emblem: SororitasFleur,
  Bookmark: SororitasBookmark,
  Crest: SororitasCrest,
  MastheadOrnament: SororitasMastheadWing,
  Divider: SororitasDivider,
  Corners: SororitasCorners,
  Watermark: SororitasWatermark,
  roomIcons: {
    home: SororitasSanctumIcon,
    focus: SororitasOratoryIcon,
    boards: SororitasPreceptoryIcon,
    "writing-desk": SororitasMissalIcon,
    library: SororitasCanonryIcon,
    chat: SororitasChantryIcon,
    calendar: SororitasMatinsIcon,
  },
};
