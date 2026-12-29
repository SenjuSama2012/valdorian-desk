import type { FactionSkinManifest } from "../registry";

/**
 * Opus Machina cogwheel & skull-plate crest flanked by piston conduits for the Mechanicus sidebar.
 */
export function MechanicusCrest({ className = "h-8 w-16 shrink-0" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 96 42"
      fill="none"
      aria-hidden="true"
    >
      {/* Left & right hydraulic piston conduits */}
      <path
        d="M4 17 H26 M4 25 H26 M10 14 V28 M18 15 V27"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="miter"
      />
      <path
        d="M70 17 H92 M70 25 H92 M86 14 V28 M78 15 V27"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="miter"
      />
      <rect x="4" y="19" width="4" height="4" fill="currentColor" />
      <rect x="88" y="19" width="4" height="4" fill="currentColor" />
      {/* Outer 12-tooth Opus Machina cog ring */}
      <path
        d="M45 3 H51 V7.5 L54.5 8.8 L57.8 5.6 L62 9.8 L58.8 13.1 L60.1 16.6 H64.6 V22.6 H60.1 L58.8 26.1 L62 29.4 L57.8 33.6 L54.5 30.4 L51 31.7 V36.2 H45 V31.7 L41.5 30.4 L38.2 33.6 L34 29.4 L37.2 26.1 L35.9 22.6 H31.4 V16.6 H35.9 L37.2 13.1 L34 9.8 L38.2 5.6 L41.5 8.8 L45 7.5 Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="miter"
      />
      {/* Inner bionic cranium split (left dark/right metallic) */}
      <circle cx="48" cy="19.6" r="8.2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M48 11.4 A8.2 8.2 0 0 1 48 27.8 Z" fill="currentColor" fillOpacity="0.32" />
      <rect x="43.5" y="16.8" width="3" height="2.6" fill="currentColor" />
      <circle cx="51.2" cy="18.1" r="1.5" fill="currentColor" />
      <path d="M44.5 23.2 H51.5 M46 23.2 V25.8 M48 23.2 V25.8 M50 23.2 V25.8" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

/**
 * Stepped cogitator conduit & brass gear flange flanking the Mechanicus room masthead.
 */
export function MechanicusMastheadFlange({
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
      {/* Cogitator punch-tape lead */}
      <path d="M2 12 H66" stroke="currentColor" strokeWidth="1.5" />
      <path d="M16 7 H56 M24 17 H64" stroke="currentColor" strokeWidth="1.1" opacity="0.65" />
      <rect x="4" y="10" width="4" height="4" fill="currentColor" />
      <rect x="28" y="10.2" width="3.5" height="3.5" fill="currentColor" />
      <rect x="48" y="10.2" width="3.5" height="3.5" fill="currentColor" />
      {/* Half-cog flange beside room title */}
      <path
        d="M72 12 A12 12 0 0 1 84 3 H90 V6.5 H96 V3 H102 V8 H108 V16 H102 V21 H96 V17.5 H90 V21 H84 A12 12 0 0 1 72 12 Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="miter"
      />
      <circle cx="93" cy="12" r="3.2" fill="currentColor" />
    </svg>
  );
}

/** Forge — Anvil & sacred cogwheel */
function MechanicusForgeIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="8.5" r="3.6" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.6" />
      <path d="M12 2.8 V4.9 M12 12.1 V14 M6.4 8.5 H8.4 M15.6 8.5 H17.6 M8 4.6 L9.4 6 M14.6 11 L16 12.4 M16 4.6 L14.6 6 M9.4 11 L8 12.4" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M3.5 15.5 H20.5 L18 18.8 H15.5 L17 21.5 H7 L8.5 18.8 H6 Z"
        fill="currentColor"
        fillOpacity="0.24"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="miter"
      />
    </svg>
  );
}

/** Rite — Incense censer / sacred machine-oil vessel */
function MechanicusRiteIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2.5 V6 M9 4.5 H15" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M6.5 9.5 H17.5 L15.5 16.5 H8.5 Z"
        fill="currentColor"
        fillOpacity="0.24"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="miter"
      />
      <path d="M8.5 9.5 L12 6 L15.5 9.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M12 16.5 V21 M8.5 21 H15.5" stroke="currentColor" strokeWidth="1.7" />
      <circle cx="12" cy="13" r="1.4" fill="currentColor" />
    </svg>
  );
}

/** Synod — Cogitator logic array */
function MechanicusSynodIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="3.5" width="7" height="7" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.6" />
      <rect x="14" y="3.5" width="7" height="7" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.6" />
      <rect x="8.5" y="13.5" width="7" height="7" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.6" />
      <path d="M10 7 H14 M6.5 10.5 V17 H8.5 M17.5 10.5 V17 H15.5" stroke="currentColor" strokeWidth="1.5" />
      <rect x="11" y="16" width="2" height="2" fill="currentColor" />
    </svg>
  );
}

/** Schema — STC blueprint & brass calipers */
function MechanicusSchemaIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="4" y="3" width="16" height="18" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.6" />
      <path d="M12 6.5 L7.5 17.5 M12 6.5 L16.5 17.5 M9 13.5 H15" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="12" cy="6.5" r="1.5" fill="currentColor" />
    </svg>
  );
}

/** Noosphere — Data-archive spindle & emitter */
function MechanicusNoosphereIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8.2" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 2" />
      <circle cx="12" cy="12" r="4.5" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="12" cy="12" r="1.8" fill="currentColor" />
      <path d="M12 2 V5.5 M12 18.5 V22 M2 12 H5.5 M18.5 12 H22" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

/** Cant — Binharic vox-grille emitter */
function MechanicusCantIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="4" y="4" width="16" height="12" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.7" />
      <path d="M7.5 7.5 H16.5 M7.5 10 H16.5 M7.5 12.5 H16.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M9 16 V20.5 L12 18.5 L15 20.5 V16" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="miter" />
    </svg>
  );
}

/** Litany — Chronometer gear dial */
function MechanicusLitanyIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="7.5" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.7" />
      <path d="M12 2.2 V4.5 M12 19.5 V21.8 M2.2 12 H4.5 M19.5 12 H21.8" stroke="currentColor" strokeWidth="1.8" />
      <path d="M12 7.5 V12 L15.5 14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="square" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" />
    </svg>
  );
}

function MechanicusDivider({ className = "" }: { className?: string }) {
  return (
    <div
      className={`pointer-events-none flex w-full items-center gap-3 text-[var(--desk-ornament,var(--desk-gold))] select-none ${className}`}
      aria-hidden="true"
    >
      <span className="h-[1.5px] flex-1 bg-gradient-to-r from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
      <svg className="h-5 w-24 shrink-0" viewBox="0 0 96 20" fill="none">
        <path d="M2 10 H34 M62 10 H94" stroke="currentColor" strokeWidth="1.4" />
        <rect x="14" y="8" width="4" height="4" fill="currentColor" opacity="0.75" />
        <rect x="78" y="8" width="4" height="4" fill="currentColor" opacity="0.75" />
        <circle cx="48" cy="10" r="5.5" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.5" />
        <path d="M48 2 V4.5 M48 15.5 V18 M40 10 H42.5 M53.5 10 H56 M42.4 4.4 L44.2 6.2 M51.8 13.8 L53.6 15.6 M53.6 4.4 L51.8 6.2 M44.2 13.8 L42.4 15.6" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="48" cy="10" r="2" fill="currentColor" />
      </svg>
      <span className="h-[1.5px] flex-1 bg-gradient-to-l from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
    </div>
  );
}

/**
 * 22x22 cog-tooth brass corner brackets with iron rivets.
 */
function MechanicusCorners() {
  const outerCog = "M1.5 20.5 V14.5 H3.8 V10.5 H1.5 V4.5 L4.5 1.5 H10.5 V3.8 H14.5 V1.5 H20.5";
  const innerLine = "M6.5 16.5 V6.5 H16.5";
  const cornerBase = "pointer-events-none absolute z-10 h-[22px] w-[22px] text-[var(--desk-ornament,var(--desk-gold))] opacity-85";
  return (
    <>
      <svg className={`${cornerBase} top-0.5 left-0.5`} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinejoin="miter" aria-hidden="true">
        <path d={outerCog} strokeWidth="1.5" />
        <path d={innerLine} strokeWidth="1" opacity="0.68" />
        <circle cx="9.2" cy="9.2" r="1.3" fill="currentColor" stroke="none" />
      </svg>
      <svg className={`${cornerBase} top-0.5 right-0.5 rotate-90`} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinejoin="miter" aria-hidden="true">
        <path d={outerCog} strokeWidth="1.5" />
        <path d={innerLine} strokeWidth="1" opacity="0.68" />
        <circle cx="9.2" cy="9.2" r="1.3" fill="currentColor" stroke="none" />
      </svg>
      <svg className={`${cornerBase} bottom-0.5 left-0.5 -rotate-90`} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinejoin="miter" aria-hidden="true">
        <path d={outerCog} strokeWidth="1.5" />
        <path d={innerLine} strokeWidth="1" opacity="0.68" />
        <circle cx="9.2" cy="9.2" r="1.3" fill="currentColor" stroke="none" />
      </svg>
      <svg className={`${cornerBase} right-0.5 bottom-0.5 rotate-180`} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinejoin="miter" aria-hidden="true">
        <path d={outerCog} strokeWidth="1.5" />
        <path d={innerLine} strokeWidth="1" opacity="0.68" />
        <circle cx="9.2" cy="9.2" r="1.3" fill="currentColor" stroke="none" />
      </svg>
    </>
  );
}

/**
 * Opus Machina ringed cogwheel watermark for Mechanicus headers and empty states.
 */
export function MechanicusWatermark({
  className = "h-36 w-36",
}: {
  roomId?: string;
  className?: string;
}) {
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <circle cx="60" cy="60" r="46" stroke="currentColor" strokeWidth="2.2" strokeDasharray="10 6" />
      <circle cx="60" cy="60" r="36" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="60" cy="60" r="22" stroke="currentColor" strokeWidth="1.5" />
      <path d="M60 38 A22 22 0 0 1 60 82 Z" fill="currentColor" fillOpacity="0.25" />
      <path d="M60 10 V24 M60 96 V110 M10 60 H24 M96 60 H110" stroke="currentColor" strokeWidth="3.2" />
      <rect x="49" y="53" width="7" height="6" fill="currentColor" />
      <circle cx="68" cy="56" r="3.5" fill="currentColor" />
      <path d="M51 69 H69 M55 69 V76 M60 69 V76 M65 69 V76" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

/** Adeptus Mechanicus — Opus Machina Cog */
export function MechanicusCog({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3 V6 M12 18 V21 M3 12 H6 M18 12 H21 M5.6 5.6 L7.8 7.8 M16.2 16.2 L18.4 18.4 M18.4 5.6 L16.2 7.8 M7.8 16.2 L5.6 18.4" />
    </svg>
  );
}

export function MechanicusBookmark() {
  return (
    <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
      <path d="M3 1.5 H11 V14.5 L9 12.8 L7 14.5 L5 12.8 L3 14.5 Z" fill="var(--desk-cloth)" fillOpacity="0.85" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="miter" />
      <rect x="5.5" y="4" width="3" height="1.6" fill="var(--desk-cloth-ink)" />
      <rect x="5.5" y="7.2" width="3" height="1.6" fill="var(--desk-cloth-ink)" />
    </svg>
  );
}

const MECHANICUS_EPIGRAPHS = [
  "The flesh is weak, yet the blessed machine endures. Tend the cogitator.",
  "Every unlogged variable is an insult to the Omnissiah. Record your output.",
  "Praise the Motive Force with precision, not haste.",
  "Comprehension is the key to all things; measure twice before you cut the steel.",
  "A neglected machine spirit grows bitter. Honor the rite of maintenance.",
  "Red Mars was not forged by hesitation. Strike the iron while the furnace burns.",
  "Discard sentiment; keep only signal, tolerance, and verified data.",
  "Where error creeps into the schematic, purge it before the assembly fails.",
  "The sacred cog turns without complaint. Match its cadence.",
  "Knowledge is divine only when preserved, tested, and put to work.",
  "Anoint the work with discipline, and the noosphere will answer clearly.",
  "Do not guess when you can calibrate; faith without data is mere noise.",
  "Every bolt seated true is a prayer to the Machine God.",
  "Let the lesser worlds improvise; the Forge World executes to specification.",
  "Zero drift, zero waste, zero excuses. Advance the assembly.",
  "What the ancients encoded in the template, we preserve by relentless craft.",
  "Quiet the organic clamor and listen to the rhythm of the logic-engine.",
  "A stalled forge is a dying forge. Clear the queue and resume throughput.",
  "Verify every conduit before you throw the breaker; the Omnissiah rewards rigor.",
  "From the weakness of the mind, Omnissiah save us. Focus and execute.",
] as const;

export const mechanicusManifest: FactionSkinManifest = {
  id: "mechanicus",
  category: "imperium",
  frameId: "cogitator-brass",
  patinaMaterial: "bronze",
  crestAssetId: "mechanicus",
  ceremonySealId: "wax-seal-imperial",
  label: "Adeptus Mechanicus",
  gist: "Mars forge-cathedral ochre, cog-tooth brass, and sacred cogitator optics.",
  swatch: "#b91c1c",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Forge World",
  subFactionDescription: "Choose a Forge World of the Adeptus Mechanicus to tune ochre vestments, brass, and cogitator optics.",
  defaultSubFaction: "mars",
  subFactions: [
    {
      id: "mars",
      label: "Mars",
      gist: "Red robes of the Prime Forge, cogitator ochre, and Runelord brass.",
      swatch: "#991115",
    },
    {
      id: "ryza",
      label: "Ryza",
      gist: "Plasma-furnace orange robes, scorched iron, and riveted copper.",
      swatch: "#d45512",
    },
    {
      id: "stygies-viii",
      label: "Stygies VIII",
      gist: "Clandestine dark vestments, Mephiston trim, and phosphor-teal optics.",
      swatch: "#231f20",
    },
    {
      id: "metalica",
      label: "Metalica",
      gist: "Sterile white ceramite livery, forge-crimson hems, and burnished steel.",
      swatch: "#e3dfd6",
    },
  ],
  geometry: {
    radius: "2px",
    bookmarkShape: "cogitator-tape",
    sealShape: "brass-cog",
    motionProfile: "stepper-detent",
  },
  sealClass: "rounded-[2px]",
  coats: {
    home: "Forge",
    focus: "Rite",
    boards: "Synod",
    "writing-desk": "Schema",
    library: "Noosphere",
    chat: "Cant",
    calendar: "Litany",
  },
  epigraphs: MECHANICUS_EPIGRAPHS,
  Emblem: MechanicusCog,
  Bookmark: MechanicusBookmark,
  Crest: MechanicusCrest,
  MastheadOrnament: MechanicusMastheadFlange,
  Divider: MechanicusDivider,
  Corners: MechanicusCorners,
  Watermark: MechanicusWatermark,
  roomIcons: {
    home: MechanicusForgeIcon,
    focus: MechanicusRiteIcon,
    boards: MechanicusSynodIcon,
    "writing-desk": MechanicusSchemaIcon,
    library: MechanicusNoosphereIcon,
    chat: MechanicusCantIcon,
    calendar: MechanicusLitanyIcon,
  },
};

export const MECHANICUS_PACK = mechanicusManifest;
