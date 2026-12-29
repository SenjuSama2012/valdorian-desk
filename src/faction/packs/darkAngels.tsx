import type { FactionSkinManifest } from "../registry";

/**
 * Winged Sword of the First Legion framed by a hooded cowl arch for the Dark Angels sidebar header.
 */
export function DarkAngelsCrest({ className = "h-8 w-16 shrink-0" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 96 42"
      fill="none"
      aria-hidden="true"
    >
      {/* Hooded cowl arch */}
      <path
        d="M32 36 V18 C32 9 39 4 48 3 C57 4 64 9 64 18 V36"
        stroke="currentColor"
        strokeWidth="1.4"
        opacity="0.5"
      />
      {/* Left monastic pinion wing */}
      <path
        d="M5 10 L36 16 L34 20 L10 15 Z M11 17.5 L35 21.5 L33.5 25 L16 22 Z M18 24.5 L34 27 L33 30 L23 28.5 Z"
        fill="currentColor"
      />
      {/* Right monastic pinion wing */}
      <path
        d="M91 10 L60 16 L62 20 L86 15 Z M85 17.5 L61 21.5 L62.5 25 L80 22 Z M78 24.5 L62 27 L63 30 L73 28.5 Z"
        fill="currentColor"
      />
      {/* Central greatsword of Caliban */}
      <path d="M48 4 V14 M41 13.5 H55" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" />
      <circle cx="48" cy="5.5" r="2" fill="currentColor" />
      <path d="M45.2 14 H50.8 L49.6 33.5 L48 39.5 L46.4 33.5 Z" fill="currentColor" />
      <path d="M48 16 V34" stroke="var(--desk-bg)" strokeWidth="1.1" />
    </svg>
  );
}

/**
 * Sweeping angelic pinion & fortress blade flanking the Dark Angels room masthead.
 */
export function DarkAngelsMastheadWing({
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
      {/* Outward sword blade */}
      <path d="M2 12 L16 9.5 H64 V14.5 H16 Z" fill="currentColor" fillOpacity="0.28" stroke="currentColor" strokeWidth="1.2" />
      <path d="M64 7 V17 M68 10 V14" stroke="currentColor" strokeWidth="1.8" />
      {/* Sweeping angelic wing beside title */}
      <path
        d="M70 5 L108 9.5 L105 13 L74 9.5 Z M75 11.5 L105 14.8 L102 17.6 L79 14.8 Z M82 16.5 L100 18.8 L97 21 L86 19.4 Z"
        fill="currentColor"
      />
    </svg>
  );
}

/** The Rock — Fortress-monastery spire rising from crag */
function DarkAngelsRockIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 2 L15 7.5 V13 H18.5 V17.5 L21 21 H3 L5.5 17.5 V13 H9 V7.5 Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinejoin="round"
      />
      <path d="M12 7.5 V21 M9 15.5 H15" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/** Watch — Watcher in the Dark hooded cowl */
function DarkAngelsWatchIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 2.5 C7.5 4.2 5.2 9.5 4.8 20.5 H19.2 C18.8 9.5 16.5 4.2 12 2.5 Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path d="M12 6.5 C9.8 8 9 11 9.5 14.5 H14.5 C15 11 14.2 8 12 6.5 Z" fill="currentColor" />
      <circle cx="10.8" cy="11.2" r="0.8" fill="var(--desk-bg)" />
      <circle cx="13.2" cy="11.2" r="0.8" fill="var(--desk-bg)" />
    </svg>
  );
}

/** Hexagram — Hexagrammaton 6-pointed star */
function DarkAngelsHexagramIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <polygon
        points="12,2.5 20,16.5 4,16.5"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinejoin="miter"
      />
      <polygon
        points="12,21.5 20,7.5 4,7.5"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinejoin="miter"
      />
      <circle cx="12" cy="12" r="1.8" fill="currentColor" />
    </svg>
  );
}

/** Chronicle — Sealed chronicle scroll */
function DarkAngelsChronicleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6 3.5 H18 V18.5 C18 19.9 16.9 21 15.5 21 H6 V3.5 Z"
        fill="currentColor"
        fillOpacity="0.2"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinejoin="round"
      />
      <path d="M9 8 H15 M9 11.5 H15" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="13.5" cy="16.2" r="2.2" fill="currentColor" />
    </svg>
  );
}

/** Librarius — Vaulted Librarius arch & codex */
function DarkAngelsLibrariusIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4.5 20.5 V10 C4.5 5.8 8 3 12 2.2 C16 3 19.5 5.8 19.5 10 V20.5 Z"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinejoin="round"
      />
      <rect x="8.2" y="9.5" width="7.6" height="8" fill="currentColor" fillOpacity="0.26" stroke="currentColor" strokeWidth="1.4" />
      <path d="M12 9.5 V17.5" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

/** Cloister — Monastic lantern / censer */
function DarkAngelsCloisterIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2.5 V6 M8 6 H16 L17.5 17.5 H6.5 Z" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" />
      <path d="M12 9.2 V14.5 M6 20.5 H18" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
      <circle cx="12" cy="11.5" r="1.4" fill="currentColor" />
    </svg>
  );
}

/** Reckoning — Reckoning dial */
function DarkAngelsReckoningIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8.8" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.7" />
      <path d="M12 5.5 V12 L16.2 14.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12 2.2 V4 M12 20 V21.8 M2.2 12 H4 M20 12 H21.8" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/**
 * Winged Sword & Hexagrammaton horizontal divider.
 */
function DarkAngelsDivider({ className = "" }: { className?: string }) {
  return (
    <div
      className={`pointer-events-none flex w-full items-center gap-3 text-[var(--desk-ornament,var(--desk-gold))] select-none ${className}`}
      aria-hidden="true"
    >
      <span className="h-[1.5px] flex-1 bg-gradient-to-r from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
      <svg className="h-5 w-24 shrink-0" viewBox="0 0 96 20" fill="none">
        <path d="M6 10 H36 M60 10 H90" stroke="currentColor" strokeWidth="1.3" />
        <path d="M16 6 L36 9.5 L35 12.2 L20 9.5 Z" fill="currentColor" />
        <path d="M80 6 L60 9.5 L61 12.2 L76 9.5 Z" fill="currentColor" />
        {/* Hexagrammaton 6-pointed star */}
        <polygon points="48,2.2 54.5,13.5 41.5,13.5" stroke="currentColor" strokeWidth="1.25" fill="currentColor" fillOpacity="0.18" />
        <polygon points="48,17.8 54.5,6.5 41.5,6.5" stroke="currentColor" strokeWidth="1.25" fill="currentColor" fillOpacity="0.18" />
        {/* Sword vertical */}
        <path d="M48 1.5 V18.5 M44.5 6.5 H51.5" stroke="currentColor" strokeWidth="1.5" />
      </svg>
      <span className="h-[1.5px] flex-1 bg-gradient-to-l from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
    </div>
  );
}

/**
 * Orthogonal crenellated battlement corner brackets (20x20) for Dark Angels stonework frames.
 */
function DarkAngelsCorners() {
  const cornerBase = "pointer-events-none absolute z-10 h-5 w-5 text-[var(--desk-ornament,var(--desk-gold))] opacity-85";
  const battlement = "M1.5 18.5 V1.5 H18.5";
  const merlons = "M4.5 15 V11.5 H6.5 V9 H4.5 V4.5 H9 V6.5 H11.5 V4.5 H15";
  return (
    <>
      <svg className={`${cornerBase} top-1 left-1`} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeLinejoin="miter" aria-hidden="true">
        <path d={battlement} strokeWidth="1.6" />
        <path d={merlons} strokeWidth="1.1" opacity="0.78" />
      </svg>
      <svg className={`${cornerBase} top-1 right-1 rotate-90`} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeLinejoin="miter" aria-hidden="true">
        <path d={battlement} strokeWidth="1.6" />
        <path d={merlons} strokeWidth="1.1" opacity="0.78" />
      </svg>
      <svg className={`${cornerBase} bottom-1 left-1 -rotate-90`} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeLinejoin="miter" aria-hidden="true">
        <path d={battlement} strokeWidth="1.6" />
        <path d={merlons} strokeWidth="1.1" opacity="0.78" />
      </svg>
      <svg className={`${cornerBase} right-1 bottom-1 rotate-180`} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeLinejoin="miter" aria-hidden="true">
        <path d={battlement} strokeWidth="1.6" />
        <path d={merlons} strokeWidth="1.1" opacity="0.78" />
      </svg>
    </>
  );
}

/**
 * Subtle Winged Sword & Hexagrammaton fortress watermark for Dark Angels headers and empty states.
 */
export function DarkAngelsWatermark({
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
      <polygon points="60,12 102,84 18,84" stroke="currentColor" strokeWidth="1.5" />
      <polygon points="60,108 102,36 18,36" stroke="currentColor" strokeWidth="1.5" />
      <path d="M16 48 L48 55 L46 61 L22 56 Z M24 62 L47 66 L46 71 L30 68 Z" fill="currentColor" />
      <path d="M104 48 L72 55 L74 61 L98 56 Z M96 62 L73 66 L74 71 L90 68 Z" fill="currentColor" />
      <path d="M60 14 V106 M46 34 H74" stroke="currentColor" strokeWidth="3.2" />
      <path d="M55 34 H65 L63 88 L60 104 L57 88 Z" fill="currentColor" />
    </svg>
  );
}

/** Dark Angels — Winged Sword */
export function DarkAngelsSword({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2.5 V21.5 M8.5 7 H15.5" />
      <path d="M3 9 L9 12 L5 14.5 L9.5 15.5" />
      <path d="M21 9 L15 12 L19 14.5 L14.5 15.5" />
    </svg>
  );
}

export function DarkAngelsBookmark() {
  return (
    <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
      <path d="M3 1.5 H11 V11.5 L7 14.8 L3 11.5 Z" fill="var(--desk-cloth)" fillOpacity="0.85" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="miter" />
      <path d="M7 3.8 V10.6 M5 6 H9" stroke="var(--desk-cloth-ink)" strokeWidth="1.15" />
    </svg>
  );
}

const DARK_ANGELS_EPIGRAPHS = [
  "Loyalty is its own reward.",
  "Keep your counsel close, and your blade closer.",
  "What is sworn in the cloister is honored in blood upon the field.",
  "Silence is the strongest wall of the Rock. Guard what you know.",
  "First in the breach, last to speak of what the victory cost.",
  "Truth weighs heavy; carry it without flinching and without witness.",
  "Every reckoning begins with merciless, honest sight. Look at the ledger.",
  "Resolve carved in Caliban stone outlasts every passing tempest.",
  "Watch the horizon, bar the gate, and finish the chronicle.",
  "A secret well kept is a duty half fulfilled. Say nothing; act.",
  "Neither haste nor hesitation belongs inside the Inner Circle.",
  "Stand unbowed in the shadow, and the Hunt will find you ready.",
  "Never forgive. Never forget. Never leave a quarry unpursued.",
  "The First Legion does not ask for praise — only that the mission be complete.",
  "You know what must be done. Step into the dark and see it through.",
  "Doubt is the first step toward the Fallen. Cut it out at the root.",
  "Let the Chapter's secrets stay buried; let your discipline stand in plain sight.",
  "When the Lion's sons commit to a hunt, they do not turn back until it ends.",
  "No excuse survives the Interrogator's gaze. Deliver the result.",
  "Wear the hood, hold the silence, and strike when the hour is yours.",
] as const;

export const darkAngelsManifest: FactionSkinManifest = {
  id: "dark-angels",
  category: "loyalist-astartes",
  frameId: "obsidian-iron",
  patinaMaterial: "wood",
  crestAssetId: "dark-angels",
  ceremonySealId: "wax-seal-imperial",
  label: "Dark Angels",
  gist: "The Rock Caliban pine, carved ashlar stonework, and Deathwing bone vellum.",
  swatch: "#00401e",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Wing",
  subFactionDescription: "Choose a Dark Angels Wing to tune fortress stonework, bone vellum, and oath-seal accents.",
  defaultSubFaction: "greenwing",
  subFactions: [
    {
      id: "greenwing",
      label: "Greenwing",
      gist: "Caliban pine armor, bleached bone parchment, and monastic granite.",
      swatch: "#00401e",
    },
    {
      id: "deathwing",
      label: "Deathwing",
      gist: "Ancient bone-ivory vellum, crimson wax oaths, and weathered bronze.",
      swatch: "#d9ccb0",
    },
    {
      id: "ravenwing",
      label: "Ravenwing",
      gist: "Midnight obsidian plate, cold steel-silver trim, and swift ashlar lines.",
      swatch: "#231f20",
    },
    {
      id: "inner-circle",
      label: "Inner Circle",
      gist: "Deep cloister emerald, gilded relic brass, and shrouded manuscript ink.",
      swatch: "#132920",
    },
  ],
  geometry: {
    radius: "2px",
    bookmarkShape: "hooded-tabard",
    sealShape: "octagonal-oath",
    motionProfile: "vigilant",
  },
  sealClass: "rounded-[2px]",
  coats: {
    home: "The Rock",
    focus: "Watch",
    boards: "Hexagram",
    "writing-desk": "Chronicle",
    library: "Librarius",
    chat: "Cloister",
    calendar: "Reckoning",
  },
  epigraphs: DARK_ANGELS_EPIGRAPHS,
  Emblem: DarkAngelsSword,
  Bookmark: DarkAngelsBookmark,
  Crest: DarkAngelsCrest,
  MastheadOrnament: DarkAngelsMastheadWing,
  Divider: DarkAngelsDivider,
  Corners: DarkAngelsCorners,
  Watermark: DarkAngelsWatermark,
  roomIcons: {
    home: DarkAngelsRockIcon,
    focus: DarkAngelsWatchIcon,
    boards: DarkAngelsHexagramIcon,
    "writing-desk": DarkAngelsChronicleIcon,
    library: DarkAngelsLibrariusIcon,
    chat: DarkAngelsCloisterIcon,
    calendar: DarkAngelsReckoningIcon,
  },
};
