import type { FactionSkinManifest } from "../registry";

/**
 * Sisters of Silence — Aquila-winged Null-Maiden Crest with Greatblade & Silence Veil.
 */
export function SistersOfSilenceCrest({ className = "h-8 w-16 shrink-0" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 96 42" fill="none" aria-hidden="true">
      {/* Left swept steel-bronze wing */}
      <path
        d="M4 9 L36 16 L34 20 L10 14.5 Z M10 17 L34.5 22 L33 25.5 L15 21.5 Z M17 24 L33.5 27.2 L32.5 30.2 L22 28 Z"
        fill="currentColor"
      />
      {/* Right swept steel-bronze wing */}
      <path
        d="M92 9 L60 16 L62 20 L86 14.5 Z M86 17 L61.5 22 L63 25.5 L81 21.5 Z M79 24 L62.5 27.2 L63.5 30.2 L74 28 Z"
        fill="currentColor"
      />
      {/* Null-Maiden Greatblade bisecting a Silent Eclipse ring */}
      <circle cx="48" cy="21" r="10.5" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="48" cy="21" r="7" stroke="currentColor" strokeWidth="0.9" strokeDasharray="2 2" opacity="0.7" />
      <path d="M48 2 L51 11 L49.6 33 L48 40 L46.4 33 L45 11 Z" fill="currentColor" />
      <path d="M40 13.5 H56 L53.5 16 H42.5 Z" fill="currentColor" />
      <circle cx="48" cy="21" r="2.2" fill="var(--desk-bg)" />
    </svg>
  );
}

/**
 * Wide Null-Maiden blade and clipped-wing ornament flanking engraved room mastheads.
 */
export function SistersOfSilenceMastheadOrnament({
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
      {/* Executioner greatblade pointing outward */}
      <path d="M2 12 L18 8.8 L15 12 L18 15.2 Z" fill="currentColor" />
      <path d="M15 12 H62" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="36" cy="12" r="3.4" stroke="currentColor" strokeWidth="1.2" />
      <path d="M33.5 12 H38.5" stroke="currentColor" strokeWidth="1.1" />
      {/* Sharp quiet pinion */}
      <path
        d="M64 5 L106 10 L103 13 L69 9.5 Z M70 11.5 L103 14.8 L100 17.6 L74 15 Z M77 16.5 L98 18.8 L95 21 L81 19.4 Z"
        fill="currentColor"
      />
    </svg>
  );
}

function SomnusIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 2.2 L19.5 6 V13 C19.5 17.4 16.2 20.6 12 22 C7.8 20.6 4.5 17.4 4.5 13 V6 Z"
        fill="currentColor"
        fillOpacity="0.2"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="11.5" r="3.2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M12 6 V17.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function VowIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2 L14.8 14.5 L12 16.8 L9.2 14.5 Z" fill="currentColor" fillOpacity="0.28" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M7.5 15.5 H16.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      <path d="M12 15.5 V21.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="12" cy="21.5" r="1.2" fill="currentColor" />
    </svg>
  );
}

function CadreIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4.5 4 H19.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path
        d="M6.8 4.5 V19.8 L12 16.2 L17.2 19.8 V4.5 Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="10.2" r="2.6" stroke="currentColor" strokeWidth="1.4" />
      <path d="M9.6 10.2 H14.4" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

function LexIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6 3.5 H18 V20.5 H6 Z"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M9 8 H15 M9 11.5 H15 M9 15 H13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M12 3.5 V2 M12 20.5 V22" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function ArchiveIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M3.5 6.5 C6.2 5 9.5 5 12 7 C14.5 5 17.8 5 20.5 6.5 V18.5 C17.8 17.2 14.5 17.2 12 19 C9.5 17.2 6.2 17.2 3.5 18.5 Z"
        fill="currentColor"
        fillOpacity="0.2"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M12 7 V19" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="7.8" cy="11.5" r="1.4" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="16.2" cy="11.5" r="1.4" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

function NullIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="7.5" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.7" />
      <path d="M5.5 18.5 L18.5 5.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      <circle cx="12" cy="12" r="2.2" fill="currentColor" />
    </svg>
  );
}

function VigilClockIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8.2" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.6" />
      <path d="M12 3.8 V6.2 M12 17.8 V20.2 M3.8 12 H6.2 M17.8 12 H20.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M12 7.5 V12 L15.5 14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SistersOfSilenceDivider({ className = "" }: { className?: string }) {
  return (
    <div
      className={`pointer-events-none flex w-full items-center gap-3 text-[var(--desk-ornament,var(--desk-gold))] select-none ${className}`}
      aria-hidden="true"
    >
      <span className="h-[1.5px] flex-1 bg-gradient-to-r from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
      <svg className="h-5 w-24 shrink-0" viewBox="0 0 96 20" fill="none">
        <path d="M4 10 H36 M60 10 H92" stroke="currentColor" strokeWidth="1.3" />
        <circle cx="48" cy="10" r="6.5" stroke="currentColor" strokeWidth="1.4" />
        <path d="M48 2 L50.4 10 L48 18 L45.6 10 Z" fill="currentColor" />
        <path d="M36 10 L41 7.8 L41 12.2 Z M60 10 L55 7.8 L55 12.2 Z" fill="currentColor" opacity="0.8" />
      </svg>
      <span className="h-[1.5px] flex-1 bg-gradient-to-l from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
    </div>
  );
}

function SistersOfSilenceCorners() {
  const outer = "M1.5 17 V3.5 L3.5 1.5 H17";
  const inner = "M5 12 V5 H12";
  const base = "pointer-events-none absolute z-10 h-5 w-5 text-[var(--desk-ornament,var(--desk-gold))] opacity-80";
  return (
    <>
      <svg className={`${base} top-1 left-1`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="1.5" />
        <path d={inner} strokeWidth="1" opacity="0.7" />
        <circle cx="3.2" cy="3.2" r="1.2" fill="currentColor" stroke="none" />
      </svg>
      <svg className={`${base} top-1 right-1 rotate-90`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="1.5" />
        <path d={inner} strokeWidth="1" opacity="0.7" />
        <circle cx="3.2" cy="3.2" r="1.2" fill="currentColor" stroke="none" />
      </svg>
      <svg className={`${base} bottom-1 left-1 -rotate-90`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="1.5" />
        <path d={inner} strokeWidth="1" opacity="0.7" />
        <circle cx="3.2" cy="3.2" r="1.2" fill="currentColor" stroke="none" />
      </svg>
      <svg className={`${base} right-1 bottom-1 rotate-180`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="1.5" />
        <path d={inner} strokeWidth="1" opacity="0.7" />
        <circle cx="3.2" cy="3.2" r="1.2" fill="currentColor" stroke="none" />
      </svg>
    </>
  );
}

export function SistersOfSilenceWatermark({
  className = "h-36 w-36",
}: {
  roomId?: string;
  className?: string;
}) {
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <circle cx="60" cy="60" r="48" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="60" cy="60" r="36" stroke="currentColor" strokeWidth="1.1" strokeDasharray="3 4" />
      <path d="M60 12 L66 44 L63 92 L60 108 L57 92 L54 44 Z" fill="currentColor" />
      <path d="M38 46 H82 L75 52 H45 Z" fill="currentColor" />
      <path d="M22 98 L98 22" stroke="currentColor" strokeWidth="1.8" opacity="0.55" />
    </svg>
  );
}

/** Sisters of Silence — Null Eclipse & Greatblade */
export function SistersOfSilenceBlade({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="6.5" />
      <path d="M12 2.5 V21.5" />
      <path d="M7.5 16.5 L16.5 7.5" />
    </svg>
  );
}

export function SistersOfSilenceBookmark() {
  return (
    <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
      <path d="M3 1.5 H11 V14.8 L7 12.2 L3 14.8 Z" fill="var(--desk-cloth)" fillOpacity="0.9" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="7" cy="6.6" r="2.2" stroke="var(--desk-cloth-ink)" strokeWidth="1.1" />
      <path d="M5.2 8.4 L8.8 4.8" stroke="var(--desk-cloth-ink)" strokeWidth="1.1" />
    </svg>
  );
}

const SISTERS_OF_SILENCE_EPIGRAPHS = [
  "Silence is not the absence of speech; it is the edge that severs the lie.",
  "Speak nothing. Let the finished work answer every question.",
  "Where the warp howls loudest, the Null-Maiden walks in total calm.",
  "The Vow of Tranquillity is kept in the hands, not the tongue.",
  "Cut away every distraction until only the objective remains.",
  "A whispered excuse is still noise. Extinguish it and begin.",
  "From the Somnus Citadel we watch without boast and strike without warning.",
  "No glamour survives the presence of the Anathema Psykana. See the task as it is.",
  "Discipline needs no applause. Hold your vigil in quiet steel.",
  "When chaos clamors for your attention, answer with an unbroken stillness.",
  "Measure the room in a single glance; act before the enemy draws breath.",
  "Burnished bronze endures the dark; quiet resolve endures the day.",
  "The Talons of the Emperor do not argue with the storm — they end it.",
  "Let lesser voices spend themselves in debate while you finish the ledger.",
  "Your attention is a sealed chamber. Admit nothing unworthy.",
  "One clean stroke of the executioner's blade settles what ten speeches cannot.",
  "Stand beside the Golden Throne in silence, and let your deeds be loud.",
  "Fear is static on the vox. Dampen it and advance.",
  "What is sworn in Thoughtmark is carried out to the last letter.",
  "Keep the silence. Keep the watch. Leave no witch-fire burning behind you.",
] as const;

export const sistersOfSilenceManifest: FactionSkinManifest = {
  id: "sisters-of-silence",
  category: "imperium",
  frameId: "marble-alabaster",
  patinaMaterial: "marble",
  crestAssetId: "sisters-of-silence",
  ceremonySealId: "wax-seal-imperial",
  label: "Sisters of Silence",
  gist: "Somnus Citadel burnished bronze, storm-steel obsidian, and null-veil stillness.",
  swatch: "#b88a4a",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Silent Cadre",
  subFactionDescription: "Choose a Silent Sisterhood Cadre to tune burnished bronze, storm-steel, and null-veil accents.",
  defaultSubFaction: "vigilators",
  subFactions: [
    {
      id: "vigilators",
      label: "Vigilators",
      gist: "Burnished bronze, storm-steel obsidian, and executioner gold.",
      swatch: "#b88a4a",
    },
    {
      id: "prosecutors",
      label: "Prosecutors",
      gist: "Somnus slate-silver, pale alabaster cloaks, and disciplined gunmetal.",
      swatch: "#8b9eb0",
    },
    {
      id: "witchseekers",
      label: "Witchseekers",
      gist: "Cindered bronze, promethium copper-amber, and ash-slate trim.",
      swatch: "#c46b2b",
    },
    {
      id: "oblivion-knights",
      label: "Oblivion Knights",
      gist: "Lunar eclipse obsidian, royal plum-violet cloaks, and antique auramite.",
      swatch: "#7b538c",
    },
  ],
  geometry: {
    radius: "3px",
    bookmarkShape: "null-pennant",
    sealShape: "silent-brooch",
    motionProfile: "null-stillness",
  },
  sealClass: "rounded-full",
  coats: {
    home: "Somnus",
    focus: "Vow",
    boards: "Cadre",
    "writing-desk": "Lex",
    library: "Archive",
    chat: "Null",
    calendar: "Vigil",
  },
  epigraphs: SISTERS_OF_SILENCE_EPIGRAPHS,
  Emblem: SistersOfSilenceBlade,
  Bookmark: SistersOfSilenceBookmark,
  Crest: SistersOfSilenceCrest,
  MastheadOrnament: SistersOfSilenceMastheadOrnament,
  Divider: SistersOfSilenceDivider,
  Corners: SistersOfSilenceCorners,
  Watermark: SistersOfSilenceWatermark,
  roomIcons: {
    home: SomnusIcon,
    focus: VowIcon,
    boards: CadreIcon,
    "writing-desk": LexIcon,
    library: ArchiveIcon,
    chat: NullIcon,
    calendar: VigilClockIcon,
  },
};
