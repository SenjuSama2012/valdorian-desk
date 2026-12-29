import type { FactionSkinManifest } from "../registry";

/**
 * Thousand Sons — Prospero Ouroboros & Scarab-Sun Crest.
 */
export function ThousandSonsCrest({ className = "h-8 w-16 shrink-0" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 96 42" fill="none" aria-hidden="true">
      {/* Solar Scarab Wings */}
      <path d="M6 15 C18 9 30 11 38 18 L35 22 C26 16 17 16 9 19 Z M14 23 C23 20 31 22 37 26 L34 29 C27 26 21 26 15 27 Z" fill="currentColor" />
      <path d="M90 15 C78 9 66 11 58 18 L61 22 C70 16 79 16 87 19 Z M82 23 C73 20 65 22 59 26 L62 29 C69 26 75 26 81 27 Z" fill="currentColor" />
      {/* Prospero Sun-Disc & Star */}
      <circle cx="48" cy="21" r="11" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.7" />
      <path d="M48 4 L51 14 L61 11 L54 21 L61 31 L51 28 L48 38 L45 28 L35 31 L42 21 L35 11 L45 14 Z" fill="currentColor" />
      <circle cx="48" cy="21" r="3" fill="var(--desk-bg)" />
    </svg>
  );
}

export function ThousandSonsMastheadOrnament({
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
      {/* Arcane staff-beam & astrolabe rings */}
      <path d="M4 12 L16 8 L14 12 L16 16 Z" fill="currentColor" />
      <path d="M14 12 H72" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="42" cy="12" r="5" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="42" cy="12" r="1.8" fill="currentColor" />
      {/* Prospero winged cartouche */}
      <path d="M70 5 C84 7 96 9 109 12 C96 15 84 17 70 19 L77 12 Z" fill="currentColor" />
    </svg>
  );
}

function ProsperoIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2.5 L20.5 19.5 H3.5 Z" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <circle cx="12" cy="13.5" r="2.6" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="12" cy="13.5" r="1" fill="currentColor" />
    </svg>
  );
}

function EnumerationsIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8.2" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="12" cy="12" r="4.6" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" />
      <path d="M12 2 V5 M12 19 V22 M2 12 H5 M19 12 H22" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function CultIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2.5 L15 8.5 L21.5 9.5 L16.8 14 L18 20.5 L12 17.4 L6 20.5 L7.2 14 L2.5 9.5 L9 8.5 Z" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

function GrimoireIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 4 H17.5 C18.8 4 19.5 4.8 19.5 6 V20 H6.5 C5.4 20 4.5 19.2 4.5 18 V5.5 C4.5 4.6 4.8 4 5 4 Z" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="12" cy="11.5" r="2.8" stroke="currentColor" strokeWidth="1.4" />
      <path d="M12 7.5 V15.5 M8 11.5 H16" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

function AthenaeumTizcaIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M3.5 6.5 C6.5 4.8 9.5 5 12 7 C14.5 5 17.5 4.8 20.5 6.5 V18.8 C17.5 17.2 14.5 17.2 12 19.2 C9.5 17.2 6.5 17.2 3.5 18.8 Z" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.6" />
      <path d="M12 7 V19.2 M7 10.5 L9 12.5 L7 14.5 M17 10.5 L15 12.5 L17 14.5" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function CorvidaeIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M2.5 12 C5.5 7 9 5.5 12 5.5 C15 5.5 18.5 7 21.5 12 C18.5 17 15 18.5 12 18.5 C9 18.5 5.5 17 2.5 12 Z" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="12" cy="12" r="2.8" fill="currentColor" />
    </svg>
  );
}

function AstrolabeIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.6" />
      <ellipse cx="12" cy="12" rx="8" ry="3.2" transform="rotate(-30 12 12)" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="12" cy="12" r="1.8" fill="currentColor" />
    </svg>
  );
}

function ThousandSonsDivider({ className = "" }: { className?: string }) {
  return (
    <div
      className={`pointer-events-none flex w-full items-center gap-3 text-[var(--desk-ornament,var(--desk-gold))] select-none ${className}`}
      aria-hidden="true"
    >
      <span className="h-[1.5px] flex-1 bg-gradient-to-r from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
      <svg className="h-5 w-24 shrink-0" viewBox="0 0 96 20" fill="none">
        <path d="M4 10 H36 M60 10 H92" stroke="currentColor" strokeWidth="1.3" />
        <circle cx="48" cy="10" r="6.5" stroke="currentColor" strokeWidth="1.3" />
        <path d="M48 2 L50.5 8 L56 10 L50.5 12 L48 18 L45.5 12 L40 10 L45.5 8 Z" fill="currentColor" />
      </svg>
      <span className="h-[1.5px] flex-1 bg-gradient-to-l from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
    </div>
  );
}

function ThousandSonsCorners() {
  const outer = "M1.5 17 V5 C1.5 3 3 1.5 5 1.5 H17";
  const arc = "M5.5 11.5 A6 6 0 0 1 11.5 5.5";
  const base = "pointer-events-none absolute z-10 h-5 w-5 text-[var(--desk-ornament,var(--desk-gold))] opacity-85";
  return (
    <>
      <svg className={`${base} top-1 left-1`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="1.5" />
        <path d={arc} strokeWidth="1.1" opacity="0.75" />
        <circle cx="4.2" cy="4.2" r="1.2" fill="currentColor" stroke="none" />
      </svg>
      <svg className={`${base} top-1 right-1 rotate-90`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="1.5" />
        <path d={arc} strokeWidth="1.1" opacity="0.75" />
        <circle cx="4.2" cy="4.2" r="1.2" fill="currentColor" stroke="none" />
      </svg>
      <svg className={`${base} bottom-1 left-1 -rotate-90`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="1.5" />
        <path d={arc} strokeWidth="1.1" opacity="0.75" />
        <circle cx="4.2" cy="4.2" r="1.2" fill="currentColor" stroke="none" />
      </svg>
      <svg className={`${base} right-1 bottom-1 rotate-180`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="1.5" />
        <path d={arc} strokeWidth="1.1" opacity="0.75" />
        <circle cx="4.2" cy="4.2" r="1.2" fill="currentColor" stroke="none" />
      </svg>
    </>
  );
}

export function ThousandSonsWatermark({
  className = "h-36 w-36",
}: {
  roomId?: string;
  className?: string;
}) {
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <circle cx="60" cy="60" r="46" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="60" cy="60" r="34" stroke="currentColor" strokeWidth="1.2" strokeDasharray="4 4" />
      <path d="M60 14 L70 46 L102 36 L78 60 L102 84 L70 74 L60 106 L50 74 L18 84 L42 60 L18 36 L50 46 Z" fill="currentColor" fillOpacity="0.24" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="60" cy="60" r="10" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

/** Thousand Sons — Prospero Astral Star */
export function ThousandSonsStar({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="7" />
      <path d="M12 2.5 L14 9 L20.5 7 L15.5 12 L20.5 17 L14 15 L12 21.5 L10 15 L3.5 17 L8.5 12 L3.5 7 L10 9 Z" />
    </svg>
  );
}

export function ThousandSonsBookmark() {
  return (
    <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
      <path d="M3 3.5 C3 2 4.8 1.5 7 1.5 C9.2 1.5 11 2 11 3.5 V14.5 L7 12.2 L3 14.5 Z" fill="var(--desk-cloth)" fillOpacity="0.9" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="7" cy="6.8" r="2" stroke="var(--desk-cloth-ink)" strokeWidth="1.1" />
      <path d="M7 3.8 V9.8 M4.8 6.8 H9.2" stroke="var(--desk-cloth-ink)" strokeWidth="1" />
    </svg>
  );
}

const THOUSAND_SONS_EPIGRAPHS = [
  "Knowledge is power; guard it well, and wield it with clarity.",
  "Ascend the Enumerations until distraction falls away like dust.",
  "All is dust — except the wisdom you carve into permanence today.",
  "Read deeply, think cleanly, and see the pattern beneath the noise.",
  "In Tizca's grand libraries, every question was a doorway to mastery.",
  "Do not guess when you can calculate, trace, and verify the truth.",
  "A disciplined mind turns the wildest storm into structured geometry.",
  "Look past the surface symptom; the true cause lies two layers deeper.",
  "The Corvidae foresee the obstacle before the first step is taken. Plan accordingly.",
  "Refine your craft as a scholar refines a theorem — until nothing superfluous remains.",
  "Ignorance is the only prison. Open the grimoire and break the lock.",
  "Let curiosity lead you, and let rigor keep your footing sure.",
  "Every great work begins as a quiet enumeration of first principles.",
  "The astrolabe aligns only for the patient hand. Take the measure of the hour.",
  "Seek understanding first; speed follows effortlessly behind comprehension.",
  "What you master in the mind cannot be stolen by fortune or flame.",
  "Prospero taught us to reach higher than safety allows — and to pay attention to the cost.",
  "Trace the threads of cause and effect until the entire board stands illuminated.",
  "Turn complexity into lucidity; that is the highest sorcery of all.",
  "Think with precision, write with grace, and leave a work worthy of the Athenaeum.",
] as const;

export const thousandSonsManifest: FactionSkinManifest = {
  id: "thousand-sons",
  category: "chaos",
  frameId: "wraithbone-spire",
  patinaMaterial: "bronze",
  crestAssetId: "thousand-sons",
  ceremonySealId: "wax-seal-chaos",
  label: "Thousand Sons",
  gist: "Prospero lapis lazuli, arcane astrolabe brass, and astral turquoise.",
  swatch: "#0284c7",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Great Cult",
  subFactionDescription: "Choose a Prospero Great Cult to tune lapis lazuli, arcane brass, and astral turquoise accents.",
  defaultSubFaction: "time",
  subFactions: [
    {
      id: "time",
      label: "Cult of Time",
      gist: "Prospero lapis lazuli, antique astrolabe brass, and chronos-cyan.",
      swatch: "#0284c7",
    },
    {
      id: "magic",
      label: "Cult of Magic",
      gist: "Deep astral indigo, aether-violet flames, and gilded sun-brass.",
      swatch: "#7c3aed",
    },
    {
      id: "knowledge",
      label: "Cult of Knowledge",
      gist: "Tizcan sandstone parchment, emerald-teal ink, and scholar's gold.",
      swatch: "#0d9488",
    },
    {
      id: "duplicity",
      label: "Cult of Duplicity",
      gist: "Pre-burning Prospero crimson-ruby, burnished gold, and midnight teal.",
      swatch: "#b91c1c",
    },
  ],
  geometry: {
    radius: "4px",
    bookmarkShape: "scarab-cartouche",
    sealShape: "prospero-sigil",
    motionProfile: "astral-drift",
  },
  sealClass: "rounded-[4px]",
  coats: {
    home: "Prospero",
    focus: "Enumerations",
    boards: "Cult",
    "writing-desk": "Grimoire",
    library: "Athenaeum-Tizca",
    chat: "Corvidae",
    calendar: "Astrolabe",
  },
  epigraphs: THOUSAND_SONS_EPIGRAPHS,
  Emblem: ThousandSonsStar,
  Bookmark: ThousandSonsBookmark,
  Crest: ThousandSonsCrest,
  MastheadOrnament: ThousandSonsMastheadOrnament,
  Divider: ThousandSonsDivider,
  Corners: ThousandSonsCorners,
  Watermark: ThousandSonsWatermark,
  roomIcons: {
    home: ProsperoIcon,
    focus: EnumerationsIcon,
    boards: CultIcon,
    "writing-desk": GrimoireIcon,
    library: AthenaeumTizcaIcon,
    chat: CorvidaeIcon,
    calendar: AstrolabeIcon,
  },
};
