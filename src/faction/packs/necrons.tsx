import type { FactionSkinManifest } from "../registry";

/**
 * Triarch Ankh flanked by Noctilith Menhir Pylons for the expanded Necrons sidebar header.
 */
export function NecronsCrest({ className = "h-8 w-16 shrink-0" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 96 42"
      fill="none"
      aria-hidden="true"
    >
      {/* Outer left & right Noctilith Menhir Pylons */}
      <path
        d="M6 36 L14 8 L22 14 L18 36 Z M25 32 L30 14 L36 18 L33 32 Z"
        fill="currentColor"
        fillOpacity="0.28"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="miter"
      />
      <path
        d="M90 36 L82 8 L74 14 L78 36 Z M71 32 L66 14 L60 18 L63 32 Z"
        fill="currentColor"
        fillOpacity="0.28"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="miter"
      />
      {/* Horizontal Gauss conduit rails */}
      <path d="M18 22 H38 M58 22 H78" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="miter" />
      <rect x="20" y="20.5" width="3" height="3" fill="currentColor" />
      <rect x="73" y="20.5" width="3" height="3" fill="currentColor" />
      {/* Central Triarch Ankh */}
      <path
        d="M48 3 L56 13 L48 22 L40 13 Z"
        fill="currentColor"
        fillOpacity="0.24"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="miter"
      />
      <polygon points="48,7.5 52,13 48,17.5 44,13" fill="currentColor" />
      <path d="M37 23 H59 M48 22 V39" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="miter" />
      <path d="M43 39 H53" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="miter" />
    </svg>
  );
}

/**
 * Angular Gauss pylon & stepped circuit conduit flanking the Necrons room masthead.
 */
export function NecronsMastheadPylon({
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
      {/* Outer angular conduit */}
      <path d="M2 12 L10 8 L18 12 L10 16 Z" fill="currentColor" />
      <path d="M18 12 H54 L60 6 H96" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="miter" />
      <path d="M36 12 L42 18 H88" stroke="currentColor" strokeWidth="1.2" opacity="0.7" strokeLinejoin="miter" />
      {/* Menhir chevron stack beside title */}
      <path
        d="M72 12 L82 4 H90 L80 12 L90 20 H82 Z"
        fill="currentColor"
        opacity="0.85"
      />
      <path
        d="M90 12 L100 4 H108 L98 12 L108 20 H100 Z"
        fill="currentColor"
      />
      <rect x="28" y="10.5" width="3" height="3" fill="currentColor" />
      <rect x="64" y="4.5" width="3" height="3" fill="currentColor" />
    </svg>
  );
}

/** Tomb — Monolith pyramid with central portal crystal */
function NecronsTombIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 2.5 L21 20.5 H3 Z"
        fill="currentColor"
        fillOpacity="0.2"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="miter"
      />
      <polygon points="12,8 15,13 12,17.5 9,13" fill="currentColor" />
      <path d="M7.5 20.5 L9.5 16.5 H14.5 L16.5 20.5" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="miter" />
    </svg>
  );
}

/** Stasis — Tesseract prism containment vault */
function NecronsStasisIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <polygon
        points="12,2.2 20.5,7 20.5,17 12,21.8 3.5,17 3.5,7"
        fill="currentColor"
        fillOpacity="0.2"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="miter"
      />
      <polygon points="12,7.2 16.2,12 12,16.8 7.8,12" fill="currentColor" />
      <path d="M12 2.2 V7.2 M12 16.8 V21.8 M3.5 7 L7.8 12 M20.5 7 L16.2 12" stroke="currentColor" strokeWidth="1.2" opacity="0.75" />
    </svg>
  );
}

/** Dynasty — Dynastic cartouche tablet */
function NecronsDynastyIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M7 2.5 H17 L20 5.5 V18.5 L17 21.5 H7 L4 18.5 V5.5 Z"
        fill="currentColor"
        fillOpacity="0.2"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="miter"
      />
      <polygon points="12,5.8 15,9 12,12.2 9,9" fill="currentColor" />
      <path d="M8 14.2 H16 M12 12.2 V18.5" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="miter" />
    </svg>
  );
}

/** Cryptek — Staff of Light */
function NecronsCryptekIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2 L16 7 L12 12 L8 7 Z" fill="currentColor" />
      <path d="M12 12 V22 M8 14.5 H16" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="miter" />
      <path d="M5.5 7 L8 9.5 M18.5 7 L16 9.5" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="miter" />
    </svg>
  );
}

/** Crypt — Engram obelisk */
function NecronsCryptIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 2 L16.5 6.5 L18 21.5 H6 L7.5 6.5 Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="miter"
      />
      <path d="M12 7 V18.5 M9.5 11 H14.5 M9 15 H15" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="miter" />
    </svg>
  );
}

/** Canoptek — Scarab */
function NecronsCanoptekIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <polygon
        points="12,4 17,9 16,18 12,20.5 8,18 7,9"
        fill="currentColor"
        fillOpacity="0.24"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="miter"
      />
      <circle cx="12" cy="9.5" r="1.6" fill="currentColor" />
      <path
        d="M7 10 L3 7.5 M17 10 L21 7.5 M7 13.5 L2.5 14 M17 13.5 L21.5 14 M8 17 L4.5 20 M16 17 L19.5 20"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="miter"
      />
    </svg>
  );
}

/** Aeon — Celestial orrery */
function NecronsAeonIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <polygon
        points="12,2.5 21.5,12 12,21.5 2.5,12"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="miter"
      />
      <circle cx="12" cy="12" r="5" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="12" cy="12" r="2" fill="currentColor" />
      <rect x="15.8" y="6.8" width="2.4" height="2.4" fill="currentColor" />
    </svg>
  );
}

function NecronsDivider({ className = "" }: { className?: string }) {
  return (
    <div
      className={`pointer-events-none flex w-full items-center gap-3 text-[var(--desk-ornament,var(--desk-accent))] select-none ${className}`}
      aria-hidden="true"
    >
      <span className="h-[1.5px] flex-1 bg-gradient-to-r from-transparent via-[var(--desk-ornament-soft,var(--desk-accent))] to-[var(--desk-ornament,var(--desk-accent))]" />
      <svg className="h-5 w-24 shrink-0" viewBox="0 0 96 20" fill="none">
        <path d="M2 10 H24 L29 5 H37" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="miter" />
        <path d="M94 10 H72 L67 5 H59" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="miter" />
        <path d="M18 10 L23 15 H36" stroke="currentColor" strokeWidth="1.1" opacity="0.65" strokeLinejoin="miter" />
        <path d="M78 10 L73 15 H60" stroke="currentColor" strokeWidth="1.1" opacity="0.65" strokeLinejoin="miter" />
        <polygon points="48,2 55,9 48,15 41,9" fill="currentColor" fillOpacity="0.25" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="miter" />
        <polygon points="48,5.5 51,9 48,12 45,9" fill="currentColor" />
        <path d="M43 16 H53 M48 15 V19" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="miter" />
      </svg>
      <span className="h-[1.5px] flex-1 bg-gradient-to-l from-transparent via-[var(--desk-ornament-soft,var(--desk-accent))] to-[var(--desk-ornament,var(--desk-accent))]" />
    </div>
  );
}

/**
 * 22x22 45-degree circuit-trace corner brackets with miter joins & node pads.
 */
function NecronsCorners() {
  const outerTrace = "M1.5 20.5 V6.5 L6.5 1.5 H20.5";
  const innerTrace = "M5.5 16 V8.5 L8.5 5.5 H16";
  const cornerBase = "pointer-events-none absolute z-10 h-[22px] w-[22px] text-[var(--desk-ornament,var(--desk-accent))] opacity-85";
  return (
    <>
      <svg
        className={`${cornerBase} top-0.5 left-0.5`}
        viewBox="0 0 22 22"
        fill="none"
        stroke="currentColor"
        strokeLinejoin="miter"
        aria-hidden="true"
      >
        <path d={outerTrace} strokeWidth="1.6" />
        <path d={innerTrace} strokeWidth="1.1" opacity="0.72" />
        <rect x="7.5" y="7.5" width="2.4" height="2.4" fill="currentColor" stroke="none" />
      </svg>
      <svg
        className={`${cornerBase} top-0.5 right-0.5 rotate-90`}
        viewBox="0 0 22 22"
        fill="none"
        stroke="currentColor"
        strokeLinejoin="miter"
        aria-hidden="true"
      >
        <path d={outerTrace} strokeWidth="1.6" />
        <path d={innerTrace} strokeWidth="1.1" opacity="0.72" />
        <rect x="7.5" y="7.5" width="2.4" height="2.4" fill="currentColor" stroke="none" />
      </svg>
      <svg
        className={`${cornerBase} bottom-0.5 left-0.5 -rotate-90`}
        viewBox="0 0 22 22"
        fill="none"
        stroke="currentColor"
        strokeLinejoin="miter"
        aria-hidden="true"
      >
        <path d={outerTrace} strokeWidth="1.6" />
        <path d={innerTrace} strokeWidth="1.1" opacity="0.72" />
        <rect x="7.5" y="7.5" width="2.4" height="2.4" fill="currentColor" stroke="none" />
      </svg>
      <svg
        className={`${cornerBase} right-0.5 bottom-0.5 rotate-180`}
        viewBox="0 0 22 22"
        fill="none"
        stroke="currentColor"
        strokeLinejoin="miter"
        aria-hidden="true"
      >
        <path d={outerTrace} strokeWidth="1.6" />
        <path d={innerTrace} strokeWidth="1.1" opacity="0.72" />
        <rect x="7.5" y="7.5" width="2.4" height="2.4" fill="currentColor" stroke="none" />
      </svg>
    </>
  );
}

/**
 * Subtle octagonal Triarch Ankh & circuit-grid watermark for Necrons headers and empty states.
 */
export function NecronsWatermark({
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
      <polygon
        points="40,10 80,10 110,40 110,80 80,110 40,110 10,80 10,40"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="miter"
      />
      <polygon
        points="46,20 74,20 100,46 100,74 74,100 46,100 20,74 20,46"
        stroke="currentColor"
        strokeWidth="1"
        strokeLinejoin="miter"
      />
      <polygon points="60,26 78,48 60,68 42,48" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="miter" />
      <polygon points="60,36 70,48 60,59 50,48" fill="currentColor" />
      <path d="M36 70 H84 M60 68 V102 M48 102 H72" stroke="currentColor" strokeWidth="3" strokeLinejoin="miter" />
    </svg>
  );
}

/** Necrons — Ankh of the Triarch */
export function NecronAnkh({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="12,3 16,8 12,13 8,8" />
      <path d="M6 13 H18" />
      <path d="M12 13 V21" />
    </svg>
  );
}

export function NecronsBookmark() {
  return (
    <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
      <polygon points="7,1.2 11.5,5.2 7,9.2 2.5,5.2" fill="currentColor" fillOpacity="0.28" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="miter" />
      <path d="M7 9.2 V14.8 M4.5 12.5 L7 14.8 L9.5 12.5" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="miter" />
    </svg>
  );
}

const NECRONS_EPIGRAPHS = [
  "Empires of flesh are brief; living metal endures the aeons.",
  "Patience is not waiting — it is outlasting every lesser star.",
  "What was broken in starlight is rebuilt in cold silence.",
  "The galaxy turns on cold geometry and older promises. Execute the sequence.",
  "Order is not requested; it is calculated and imposed.",
  "Sixty million years is a brief slumber for a sovereign will. Awaken.",
  "Every variable yields when measured across centuries. Do not rush the ledger.",
  "Let the lesser dynasties clamor; the Tomb World awakens on schedule.",
  "Precision outlives passion in every age of iron and ash.",
  "Nothing is truly lost that remains inscribed in engram. Record your work.",
  "Time is not an enemy to those who mastered stasis. Command the hour.",
  "Step by step, conduit by conduit, the Infinite Empire resumes.",
  "Emotion is a flaw of meat and marrow. Purge the distraction and proceed.",
  "We slew the gods of the stars; do not tell me this task is beyond you.",
  "Your protocols are slipping, mortal. Realign the matrix and finish the directive.",
  "A dynasty does not negotiate with chaos. It erases it.",
  "The Gauss beam leaves no residue. Leave no task half-disintegrated.",
  "Do not mistake stillness for dormancy; the monolith is already charging.",
  "Bow to the logic of the Silent King: what is begun must be brought to completion.",
  "All flesh returns to dust. Only the work carved in necrodermis remains.",
] as const;

export const necronsManifest: FactionSkinManifest = {
  id: "necrons",
  category: "xenos",
  frameId: "cogitator-brass",
  patinaMaterial: "bronze",
  crestAssetId: "necrons",
  ceremonySealId: "compass-medallion",
  label: "Necrons",
  gist: "Living metal obsidian, octagonal chamfers, and blazing gauss emerald.",
  swatch: "#2bd97c",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Dynasty",
  subFactionDescription: "Choose a Necron Dynasty to tune necrodermis metal and gauss conduit accents.",
  defaultSubFaction: "szarekhan",
  subFactions: [
    {
      id: "szarekhan",
      label: "Szarekhan",
      gist: "Obsidian tomb-stone, burnished bronze-gold, and blazing emerald gauss.",
      swatch: "#c9a86b",
    },
    {
      id: "sautekh",
      label: "Sautekh",
      gist: "Living silver necrodermis, steel conduits, and emerald-green phase fire.",
      swatch: "#b1b5b8",
    },
    {
      id: "novokh",
      label: "Novokh",
      gist: "Blood-stained tomb iron, weathered bronze, and crimson flayer conduits.",
      swatch: "#8f1822",
    },
    {
      id: "nephrekh",
      label: "Nephrekh",
      gist: "Metagold necrodermis, sun-forged brass, and amber solar phase light.",
      swatch: "#e3b53c",
    },
  ],
  geometry: {
    radius: "0px",
    bookmarkShape: "gauss-conduit",
    sealShape: "hex-engram",
    motionProfile: "phase-snap",
  },
  sealClass: "rounded-none",
  coats: {
    home: "Tomb",
    focus: "Stasis",
    boards: "Dynasty",
    "writing-desk": "Cryptek",
    library: "Crypt",
    chat: "Canoptek",
    calendar: "Aeon",
  },
  epigraphs: NECRONS_EPIGRAPHS,
  Emblem: NecronAnkh,
  Bookmark: NecronsBookmark,
  Crest: NecronsCrest,
  MastheadOrnament: NecronsMastheadPylon,
  Divider: NecronsDivider,
  Corners: NecronsCorners,
  Watermark: NecronsWatermark,
  roomIcons: {
    home: NecronsTombIcon,
    focus: NecronsStasisIcon,
    boards: NecronsDynastyIcon,
    "writing-desk": NecronsCryptekIcon,
    library: NecronsCryptIcon,
    chat: NecronsCanoptekIcon,
    calendar: NecronsAeonIcon,
  },
};
