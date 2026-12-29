import type { FactionSkinManifest } from "../registry";

/**
 * Drukhari — Commorragh Razor-Spire & Splinter Crest.
 */
export function DrukhariCrest({ className = "h-8 w-16 shrink-0" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 96 42" fill="none" aria-hidden="true">
      {/* Razor-curved Commorrite flank blades */}
      <path d="M4 10 C18 11 30 16 40 24 L36 27 C25 20 15 16 6 16 Z" fill="currentColor" />
      <path d="M92 10 C78 11 66 16 56 24 L60 27 C71 20 81 16 90 16 Z" fill="currentColor" />
      <path d="M16 25 C24 24 32 27 38 32 L33 34 C27 30 22 29 14 29 Z" fill="currentColor" opacity="0.78" />
      <path d="M80 25 C72 24 64 27 58 32 L63 34 C69 30 74 29 82 29 Z" fill="currentColor" opacity="0.78" />
      {/* Central Kabal splinter-diamond */}
      <path d="M48 2 L55 21 L48 40 L41 21 Z" fill="currentColor" />
      <path d="M48 10 L51 21 L48 32 L45 21 Z" fill="var(--desk-bg)" />
    </svg>
  );
}

export function DrukhariMastheadOrnament({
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
      <path d="M2 12 L22 7 L17 12 L22 17 Z" fill="currentColor" />
      <path d="M18 12 H76" stroke="currentColor" strokeWidth="1.3" />
      <path d="M62 4 C76 7 92 9 109 12 C92 15 76 17 62 20 L70 12 Z" fill="currentColor" />
      <path d="M36 9 L44 12 L36 15 L39 12 Z" fill="currentColor" opacity="0.85" />
    </svg>
  );
}

function KabalIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2 L18 12 L12 22 L6 12 Z" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="miter" />
      <path d="M3.5 9.5 L12 13 L20.5 9.5" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function RaidIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 19 L19.5 4.5 L15.5 14 L20 15.5 L9.5 20.5 L11.5 14.5 Z" fill="currentColor" fillOpacity="0.24" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="miter" />
    </svg>
  );
}

function ArenaIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 6 L12 3 L20 6 V17 L12 21 L4 17 Z" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.6" />
      <path d="M7.5 15.5 L16.5 8.5 M7.5 8.5 L16.5 15.5" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function HaemonculusIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2.5 L15.5 11 L12 21.5 L8.5 11 Z" fill="currentColor" fillOpacity="0.24" stroke="currentColor" strokeWidth="1.6" />
      <path d="M6.5 11 H17.5" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function OssuaryIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 4 L12 7 L19 4 V19 L12 16.5 L5 19 Z" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.6" />
      <path d="M12 7 V16.5" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function SplinterIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M3 12 L12 4 L21 12 L12 20 Z" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.6" />
      <path d="M8.5 12 L12 8.5 L15.5 12 L12 15.5 Z" fill="currentColor" />
    </svg>
  );
}

function MidnightIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M15.8 4.2 A8 8 0 1 0 19.8 15.8 A6.2 6.2 0 1 1 15.8 4.2 Z" fill="currentColor" fillOpacity="0.25" stroke="currentColor" strokeWidth="1.6" />
      <path d="M16 6 L17.5 9.5 L21 11 L17.5 12.5 L16 16 L14.5 12.5 L11 11 L14.5 9.5 Z" fill="currentColor" />
    </svg>
  );
}

function DrukhariDivider({ className = "" }: { className?: string }) {
  return (
    <div
      className={`pointer-events-none flex w-full items-center gap-3 text-[var(--desk-ornament,var(--desk-gold))] select-none ${className}`}
      aria-hidden="true"
    >
      <span className="h-[1.5px] flex-1 bg-gradient-to-r from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
      <svg className="h-5 w-24 shrink-0" viewBox="0 0 96 20" fill="none">
        <path d="M6 10 L26 6 L22 10 L26 14 Z M90 10 L70 6 L74 10 L70 14 Z" fill="currentColor" opacity="0.8" />
        <path d="M48 2 L54 10 L48 18 L42 10 Z" fill="currentColor" />
        <path d="M24 10 H42 M54 10 H72" stroke="currentColor" strokeWidth="1.2" />
      </svg>
      <span className="h-[1.5px] flex-1 bg-gradient-to-l from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
    </div>
  );
}

function DrukhariCorners() {
  const outer = "M1.5 17 L4.5 4.5 L17 1.5";
  const thorn = "M1.5 1.5 L8 8";
  const base = "pointer-events-none absolute z-10 h-5 w-5 text-[var(--desk-ornament,var(--desk-gold))] opacity-85";
  return (
    <>
      <svg className={`${base} top-1 left-1`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="1.6" />
        <path d={thorn} strokeWidth="1.1" opacity="0.7" />
      </svg>
      <svg className={`${base} top-1 right-1 rotate-90`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="1.6" />
        <path d={thorn} strokeWidth="1.1" opacity="0.7" />
      </svg>
      <svg className={`${base} bottom-1 left-1 -rotate-90`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="1.6" />
        <path d={thorn} strokeWidth="1.1" opacity="0.7" />
      </svg>
      <svg className={`${base} right-1 bottom-1 rotate-180`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="1.6" />
        <path d={thorn} strokeWidth="1.1" opacity="0.7" />
      </svg>
    </>
  );
}

export function DrukhariWatermark({
  className = "h-36 w-36",
}: {
  roomId?: string;
  className?: string;
}) {
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <path d="M60 8 L76 60 L60 112 L44 60 Z" fill="currentColor" fillOpacity="0.28" stroke="currentColor" strokeWidth="1.8" />
      <path d="M12 42 C32 45 48 52 60 64 C72 52 88 45 108 42 C92 54 78 64 60 76 C42 64 28 54 12 42 Z" fill="currentColor" />
    </svg>
  );
}

/** Drukhari — Kabal Blade */
export function DrukhariBlade({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2 L16 12 L12 22 L8 12 Z" />
      <path d="M5 10 L12 13 L19 10" />
    </svg>
  );
}

export function DrukhariBookmark() {
  return (
    <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
      <path d="M7 1.2 L11.5 7 L7 15 L2.5 7 Z" fill="var(--desk-cloth)" fillOpacity="0.9" stroke="currentColor" strokeWidth="1.2" />
      <path d="M7 4.2 L8.8 7.2 L7 10.8 L5.2 7.2 Z" fill="var(--desk-cloth-ink)" />
    </svg>
  );
}

const DRUKHARI_EPIGRAPHS = [
  "Mercy is a currency spent only by the prey. Take what is yours.",
  "Strike fast, strike clean, and vanish before the slower minds realize the raid began.",
  "In Commorragh, hesitation is an invitation to the arena. Move with razor intent.",
  "Sharpen every edge of your craft until elegance and lethality are indistinguishable.",
  "Let the dull and lumbering toil in mud; a Kabalite commands the heights.",
  "Precision is the finest cruelty. Leave no jagged loose ends behind.",
  "Every obstacle is merely a spire waiting to be claimed by a sharper will.",
  "Outthink, outpace, and outmaneuver — never fight on terms set by lesser rivals.",
  "The Dark City rewards audacity backed by flawless execution.",
  "Do not beg for time; steal it from the trivial and spend it on mastery.",
  "A splinter finds the smallest gap in the armor. Find the leverage and press it.",
  "Complacency is slow poison. Stay hungry, stay swift, stay untouchable.",
  "Your rivals still debate the map while you have already seized the prize.",
  "Craft the plan like a Haemonculus — cold, deliberate, and impossible to undo.",
  "Midnight belongs to those who never blink when the shadows move.",
  "Elegance without ruthlessness is ornament; combine both and rule the room.",
  "Waste nothing — not a minute, not a blade, not a single advantage.",
  "Look down from the high spires and choose your target with clinical delight.",
  "When the Webway gate opens, step through first or be left in the dust.",
  "Dominion is not inherited in Commorragh. It is taken, hour by hour.",
] as const;

export const drukhariManifest: FactionSkinManifest = {
  id: "drukhari",
  category: "xenos",
  frameId: "wraithbone-spire",
  patinaMaterial: "vellum",
  crestAssetId: "drukhari",
  ceremonySealId: "compass-medallion",
  label: "Drukhari",
  gist: "Commorragh obsidian spires, Kabal amethyst, and razor venom jade.",
  swatch: "#10b981",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Commorrite Kabal",
  subFactionDescription: "Choose a Dark City Kabal to tune obsidian spires, venom jade, and amethyst rift accents.",
  defaultSubFaction: "black-heart",
  subFactions: [
    {
      id: "black-heart",
      label: "Kabal of the Black Heart",
      gist: "Commorrite obsidian, venom-jade edges, and nocturnal amethyst.",
      swatch: "#10b981",
    },
    {
      id: "poisoned-tongue",
      label: "Kabal of the Poisoned Tongue",
      gist: "Dusk-indigo obsidian, razor sapphire, and toxic chartreuse highlights.",
      swatch: "#6366f1",
    },
    {
      id: "flayed-skull",
      label: "Kabal of the Flayed Skull",
      gist: "Crimson-flecked shadow, burnished scarlet blades, and razor bone.",
      swatch: "#e11d48",
    },
    {
      id: "obsidian-rose",
      label: "Kabal of the Obsidian Rose",
      gist: "Velvet midnight plum, forged rose-magenta, and silver-steel filigree.",
      swatch: "#c026d3",
    },
  ],
  geometry: {
    radius: "2px",
    bookmarkShape: "splinter-blade",
    sealShape: "obsidian-shard",
    motionProfile: "razor-dart",
  },
  sealClass: "rounded-[1px]",
  coats: {
    home: "Kabal",
    focus: "Raid",
    boards: "Arena",
    "writing-desk": "Haemonculus",
    library: "Ossuary",
    chat: "Splinter",
    calendar: "Midnight",
  },
  epigraphs: DRUKHARI_EPIGRAPHS,
  Emblem: DrukhariBlade,
  Bookmark: DrukhariBookmark,
  Crest: DrukhariCrest,
  MastheadOrnament: DrukhariMastheadOrnament,
  Divider: DrukhariDivider,
  Corners: DrukhariCorners,
  Watermark: DrukhariWatermark,
  roomIcons: {
    home: KabalIcon,
    focus: RaidIcon,
    boards: ArenaIcon,
    "writing-desk": HaemonculusIcon,
    library: OssuaryIcon,
    chat: SplinterIcon,
    calendar: MidnightIcon,
  },
};
