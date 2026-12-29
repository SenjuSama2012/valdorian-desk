import type { FactionSkinManifest } from "../registry";

/**
 * World Eaters — Fanged Chain-Maw & Brass Gladiator Crest.
 */
export function WorldEatersCrest({ className = "h-8 w-16 shrink-0" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 96 42" fill="none" aria-hidden="true">
      {/* Crossed chain-axe silhouettes */}
      <path d="M6 12 L28 18 L25 24 L6 28 L12 20 Z" fill="currentColor" opacity="0.88" />
      <path d="M90 12 L68 18 L71 24 L90 28 L84 20 Z" fill="currentColor" opacity="0.88" />
      {/* Fanged World-Devouring Maw */}
      <circle cx="48" cy="21" r="14" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="2.2" />
      <path d="M35 16 L40 22 L44 16 L48 23 L52 16 L56 22 L61 16" stroke="currentColor" strokeWidth="2" strokeLinejoin="miter" />
      <path d="M37 26 L42 21 L48 27 L54 21 L59 26" stroke="currentColor" strokeWidth="2" strokeLinejoin="miter" />
    </svg>
  );
}

export function WorldEatersMastheadOrnament({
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
      {/* Chain-teeth bar */}
      <path d="M2 12 L16 6 L14 12 L16 18 Z" fill="currentColor" />
      <path d="M16 12 H96" stroke="currentColor" strokeWidth="2" />
      <path d="M26 8 L31 12 L26 16 M42 8 L47 12 L42 16 M58 8 L63 12 L58 16 M74 8 L79 12 L74 16" stroke="currentColor" strokeWidth="1.6" />
      <path d="M90 5 L108 12 L90 19 L95 12 Z" fill="currentColor" />
    </svg>
  );
}

function PitIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8.2" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.8" />
      <path d="M5.5 11 L9 14.5 L12 10.5 L15 14.5 L18.5 11" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="miter" />
    </svg>
  );
}

function NailsIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M6 4 V16 L8.5 20 L11 16 V4 M13 4 V16 L15.5 20 L18 16 V4" fill="currentColor" fillOpacity="0.24" stroke="currentColor" strokeWidth="1.7" />
      <path d="M4 7 H20" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

function WarhostIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 5 H20 L17 19 L12 16 L7 19 Z" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.7" />
      <path d="M8.5 9.5 L12 13 L15.5 9.5" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

function BrandIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2.5 L19 12 L12 21.5 L5 12 Z" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.7" />
      <path d="M12 6.5 V17.5 M8.5 12 H15.5" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

function SkullsIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M6 10 A6 6 0 1 1 18 10 C18 13.2 16.5 14.8 15.5 16 V19.5 H8.5 V16 C7.5 14.8 6 13.2 6 10 Z" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.7" />
      <circle cx="9.6" cy="10.8" r="1.3" fill="currentColor" />
      <circle cx="14.4" cy="10.8" r="1.3" fill="currentColor" />
      <path d="M10.5 16.5 V19.5 M13.5 16.5 V19.5" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function HowlIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 12 L9 5 L12 10 L15 5 L20 12 L15 19 L12 14 L9 19 Z" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="miter" />
    </svg>
  );
}

function RampageIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 18 L10 6 L14 13 L20 4" stroke="currentColor" strokeWidth="2.1" strokeLinejoin="miter" />
      <path d="M15.5 4 H20 V8.5" stroke="currentColor" strokeWidth="2" />
      <path d="M4 20.5 H20" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function WorldEatersDivider({ className = "" }: { className?: string }) {
  return (
    <div
      className={`pointer-events-none flex w-full items-center gap-3 text-[var(--desk-ornament,var(--desk-gold))] select-none ${className}`}
      aria-hidden="true"
    >
      <span className="h-[1.5px] flex-1 bg-gradient-to-r from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
      <svg className="h-5 w-24 shrink-0" viewBox="0 0 96 20" fill="none">
        <path d="M4 10 H36 M60 10 H92" stroke="currentColor" strokeWidth="1.8" />
        <circle cx="48" cy="10" r="7" stroke="currentColor" strokeWidth="1.8" />
        <path d="M42 8 L45 12 L48 8 L51 12 L54 8" stroke="currentColor" strokeWidth="1.6" />
      </svg>
      <span className="h-[1.5px] flex-1 bg-gradient-to-l from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
    </div>
  );
}

function WorldEatersCorners() {
  const outer = "M1.5 17 V1.5 H17";
  const tooth = "M1.5 7 L7 1.5";
  const base = "pointer-events-none absolute z-10 h-5 w-5 text-[var(--desk-ornament,var(--desk-gold))] opacity-85";
  return (
    <>
      <svg className={`${base} top-1 left-1`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="2" />
        <path d={tooth} strokeWidth="1.6" />
      </svg>
      <svg className={`${base} top-1 right-1 rotate-90`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="2" />
        <path d={tooth} strokeWidth="1.6" />
      </svg>
      <svg className={`${base} bottom-1 left-1 -rotate-90`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="2" />
        <path d={tooth} strokeWidth="1.6" />
      </svg>
      <svg className={`${base} right-1 bottom-1 rotate-180`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="2" />
        <path d={tooth} strokeWidth="1.6" />
      </svg>
    </>
  );
}

export function WorldEatersWatermark({
  className = "h-36 w-36",
}: {
  roomId?: string;
  className?: string;
}) {
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <circle cx="60" cy="60" r="46" stroke="currentColor" strokeWidth="3" />
      <path d="M22 48 L38 66 L50 48 L60 70 L70 48 L82 66 L98 48" stroke="currentColor" strokeWidth="4" strokeLinejoin="miter" />
      <path d="M28 76 L46 60 L60 80 L74 60 L92 76" stroke="currentColor" strokeWidth="3.5" strokeLinejoin="miter" />
    </svg>
  );
}

/** World Eaters — Chain Maw / Fang */
export function WorldEatersEmblem({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="7" />
      <path d="M6 12 L9 9 L12 12 L15 9 L18 12" />
      <path d="M8 15 L12 12 L16 15" />
    </svg>
  );
}

export function WorldEatersBookmark() {
  return (
    <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
      <path d="M2.5 1.5 H11.5 V14.8 L9 12.6 L7 14.8 L5 12.6 L2.5 14.8 Z" fill="var(--desk-cloth)" fillOpacity="0.9" stroke="currentColor" strokeWidth="1.2" />
      <path d="M4.5 6 L6.2 8 L7.8 6 L9.5 8" stroke="var(--desk-cloth-ink)" strokeWidth="1.2" />
    </svg>
  );
}

const WORLD_EATERS_EPIGRAPHS = [
  "No retreat, no hesitation — break the wall in front of you.",
  "The arena does not care how tired you are. Pick up the axe and finish the bout.",
  "Stop circling the problem and tear straight through its center.",
  "Blood, sweat, and hammered brass — nothing worthwhile is won gently.",
  "Silence the doubt with momentum. Action cures what overthinking rots.",
  "In the fighting pits of Nuceria, only the relentless walk out standing.",
  "Every unfinished task is a chain around your wrist. Snap it now.",
  "Do not negotiate with procrastination. Crush it on the first charge.",
  "Fury without direction is noise; fury aimed at one target is unstoppable.",
  "Burn the excuses on the altar of discipline and march forward.",
  "If the door will not open, bring the chainaxe and make a wider doorway.",
  "Sweat in the pit today so nothing can break you tomorrow.",
  "Eightfold focus, zero mercy for wasted hours.",
  "Let lesser minds tremble at the workload — you were built for the heavy fight.",
  "Strike hard, strike again, and do not stop until the ledger is cleared.",
  "Pain is temporary; leaving a battle half-fought is permanent shame.",
  "The Nails bite deepest when you stand still. Keep moving.",
  "Turn frustration into fuel and hammer the work into submission.",
  "No trophy is given for almost crossing the line. Finish it.",
  "Roar once, lock your grip, and claim the day.",
] as const;

export const worldEatersManifest: FactionSkinManifest = {
  id: "world-eaters",
  category: "chaos",
  frameId: "obsidian-iron",
  patinaMaterial: "bronze",
  crestAssetId: "world-eaters",
  ceremonySealId: "wax-seal-chaos",
  label: "World Eaters",
  gist: "Hammered battle-brass, warhost crimson iron, and pre-heresy bone.",
  swatch: "#dc2626",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Warband",
  subFactionDescription: "Choose a Twelfth Legion Warband to tune hammered brass, warhost crimson, and iron-pit accents.",
  defaultSubFaction: "berzerkers",
  subFactions: [
    {
      id: "berzerkers",
      label: "Khorne Berzerkers",
      gist: "Scorched crimson plate, hammered battle-brass, and iron chains.",
      swatch: "#dc2626",
    },
    {
      id: "skulltakers",
      label: "Skulltakers",
      gist: "Smoked bronze, dried blood-iron, and sun-bleached bone trim.",
      swatch: "#b45309",
    },
    {
      id: "gladiator-cadre",
      label: "Gladiator Cadre 331",
      gist: "Pre-heresy bone ivory, cobalt pit-pauldrons, and tarnished brass.",
      swatch: "#2563eb",
    },
    {
      id: "red-butchers",
      label: "Red Butchers",
      gist: "Cindered forge-obsidian, incandescent ember-brass, and slaughter crimson.",
      swatch: "#991b1b",
    },
  ],
  geometry: {
    radius: "2px",
    bookmarkShape: "chain-tassel",
    sealShape: "brass-fang",
    motionProfile: "chain-strike",
  },
  sealClass: "rounded-[2px]",
  coats: {
    home: "Pit",
    focus: "Nails",
    boards: "Warhost",
    "writing-desk": "Brand",
    library: "Skulls",
    chat: "Howl",
    calendar: "Rampage",
  },
  epigraphs: WORLD_EATERS_EPIGRAPHS,
  Emblem: WorldEatersEmblem,
  Bookmark: WorldEatersBookmark,
  Crest: WorldEatersCrest,
  MastheadOrnament: WorldEatersMastheadOrnament,
  Divider: WorldEatersDivider,
  Corners: WorldEatersCorners,
  Watermark: WorldEatersWatermark,
  roomIcons: {
    home: PitIcon,
    focus: NailsIcon,
    boards: WarhostIcon,
    "writing-desk": BrandIcon,
    library: SkullsIcon,
    chat: HowlIcon,
    calendar: RampageIcon,
  },
};
