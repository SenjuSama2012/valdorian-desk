import type { FactionSkinManifest } from "../registry";

/**
 * Asuryani Rune flanked by sweeping wraithbone ribs and spiritstone cabochons for the Aeldari sidebar.
 */
export function AeldariCrest({ className = "h-8 w-16 shrink-0" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 96 42"
      fill="none"
      aria-hidden="true"
    >
      {/* Sweeping left & right wraithbone ribs */}
      <path
        d="M4 26 C14 14 26 10 38 14 M10 32 C20 22 29 19 38 22"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M92 26 C82 14 70 10 58 14 M86 32 C76 22 67 19 58 22"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {/* Flanking spiritstone cabochons */}
      <ellipse cx="22" cy="18" rx="3.2" ry="5" transform="rotate(-18 22 18)" fill="currentColor" fillOpacity="0.28" stroke="currentColor" strokeWidth="1.3" />
      <ellipse cx="74" cy="18" rx="3.2" ry="5" transform="rotate(18 74 18)" fill="currentColor" fillOpacity="0.28" stroke="currentColor" strokeWidth="1.3" />
      {/* Central Asuryani Rune & Webway spire */}
      <path
        d="M48 3 L59 35 H37 Z"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path d="M48 3 V19 M41 26 H55" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <ellipse cx="48" cy="24" rx="3.4" ry="5.2" fill="currentColor" />
      <path d="M42 38.5 C45 36.5 51 36.5 54 38.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Flowing wraithbone rib & spiritstone cabochon flanking the Aeldari room masthead.
 */
export function AeldariMastheadSpire({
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
      <path
        d="M2 12 C22 12 42 5 74 8 C88 9.5 98 11 108 12"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M16 12 C34 12 52 19 80 16 C92 14.5 100 13 108 12"
        stroke="currentColor"
        strokeWidth="1.2"
        opacity="0.72"
        strokeLinecap="round"
      />
      <ellipse cx="86" cy="12" rx="6.5" ry="3.8" fill="currentColor" fillOpacity="0.25" stroke="currentColor" strokeWidth="1.4" />
      <ellipse cx="86" cy="12" rx="2.6" ry="1.6" fill="currentColor" />
      <path d="M2 12 L10 9.5 L8 12 L10 14.5 Z" fill="currentColor" />
    </svg>
  );
}

/** Craftworld — Wraithbone dome spire */
function AeldariCraftworldIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 2.5 C16.5 7 19 12.5 19 19.5 H5 C5 12.5 7.5 7 12 2.5 Z"
        fill="currentColor"
        fillOpacity="0.2"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <ellipse cx="12" cy="13.5" rx="2.4" ry="4" fill="currentColor" />
      <path d="M3 19.5 H21" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** Path — Waystone spiritstone cabochon */
function AeldariPathIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <ellipse
        cx="12"
        cy="12"
        rx="5.5"
        ry="9"
        fill="currentColor"
        fillOpacity="0.2"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <ellipse cx="12" cy="12" rx="2.3" ry="4.5" fill="currentColor" />
      <path d="M12 1.8 V3 M12 21 V22.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** Seer — Seer Council runestones */
function AeldariSeerIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 3 L19 19 H5 Z" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <circle cx="12" cy="13.5" r="2.6" stroke="currentColor" strokeWidth="1.5" />
      <path d="M12 3 V10.9 M8.5 16.5 H15.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** Bonesinger — Wraithbone harp / singing quill */
function AeldariBonesingerIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M17.5 3.5 C12 4.5 7 9.5 6.5 18.5 L12 16 C16 14 18.5 9.5 17.5 3.5 Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M5 20.5 L16 6.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** Circuit — Infinity Circuit crystal matrix */
function AeldariCircuitIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M5 12 C5 8.5 8.5 7.5 12 12 C15.5 16.5 19 15.5 19 12 C19 8.5 15.5 7.5 12 12 C8.5 16.5 5 15.5 5 12 Z"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <circle cx="8" cy="12" r="1.4" fill="currentColor" />
      <circle cx="16" cy="12" r="1.4" fill="currentColor" />
    </svg>
  );
}

/** Webway — Webway arch gate */
function AeldariWebwayIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M5 20.5 V11 C5 6.2 8.2 3 12 3 C15.8 3 19 6.2 19 11 V20.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M8.5 20.5 V11.5 C8.5 8.5 10 6.5 12 6.5 C14 6.5 15.5 8.5 15.5 11.5 V20.5"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <ellipse cx="12" cy="13.5" rx="1.6" ry="2.8" fill="currentColor" />
    </svg>
  );
}

/** Strand — Skein of Fate crescent & star */
function AeldariStrandIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M15.5 4.2 A8 8 0 1 0 19.5 15.8 A6.2 6.2 0 1 1 15.5 4.2 Z"
        fill="currentColor"
        fillOpacity="0.24"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M16.5 6.5 L17.6 9.4 L20.5 10.5 L17.6 11.6 L16.5 14.5 L15.4 11.6 L12.5 10.5 L15.4 9.4 Z" fill="currentColor" />
    </svg>
  );
}

function AeldariDivider({ className = "" }: { className?: string }) {
  return (
    <div
      className={`pointer-events-none flex w-full items-center gap-3 text-[var(--desk-ornament,var(--desk-gold))] select-none ${className}`}
      aria-hidden="true"
    >
      <span className="h-[1.5px] flex-1 bg-gradient-to-r from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
      <svg className="h-5 w-24 shrink-0" viewBox="0 0 96 20" fill="none">
        <path d="M4 10 C18 4 30 4 40 10 C30 16 18 16 4 10 Z" stroke="currentColor" strokeWidth="1.2" opacity="0.72" />
        <path d="M92 10 C78 4 66 4 56 10 C66 16 78 16 92 10 Z" stroke="currentColor" strokeWidth="1.2" opacity="0.72" />
        <path d="M40 16 C40 6 44 2.5 48 2.5 C52 2.5 56 6 56 16" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <ellipse cx="48" cy="11.5" rx="3.2" ry="5" fill="currentColor" />
      </svg>
      <span className="h-[1.5px] flex-1 bg-gradient-to-l from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
    </div>
  );
}

/**
 * 22x22 sweeping wraithbone rib corners with spiritstone cabochons.
 */
function AeldariCorners() {
  const outerRib = "M1.5 20.5 C1.5 9 9 1.5 20.5 1.5";
  const innerRib = "M5.5 17 C5.5 10.5 10.5 5.5 17 5.5";
  const cornerBase = "pointer-events-none absolute z-10 h-[22px] w-[22px] text-[var(--desk-ornament,var(--desk-gold))] opacity-85";
  return (
    <>
      <svg className={`${cornerBase} top-0.5 left-0.5`} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
        <path d={outerRib} strokeWidth="1.6" />
        <path d={innerRib} strokeWidth="1" opacity="0.7" />
        <ellipse cx="6.2" cy="6.2" rx="2.6" ry="1.6" transform="rotate(-45 6.2 6.2)" fill="currentColor" stroke="none" />
      </svg>
      <svg className={`${cornerBase} top-0.5 right-0.5 rotate-90`} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
        <path d={outerRib} strokeWidth="1.6" />
        <path d={innerRib} strokeWidth="1" opacity="0.7" />
        <ellipse cx="6.2" cy="6.2" rx="2.6" ry="1.6" transform="rotate(-45 6.2 6.2)" fill="currentColor" stroke="none" />
      </svg>
      <svg className={`${cornerBase} bottom-0.5 left-0.5 -rotate-90`} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
        <path d={outerRib} strokeWidth="1.6" />
        <path d={innerRib} strokeWidth="1" opacity="0.7" />
        <ellipse cx="6.2" cy="6.2" rx="2.6" ry="1.6" transform="rotate(-45 6.2 6.2)" fill="currentColor" stroke="none" />
      </svg>
      <svg className={`${cornerBase} right-0.5 bottom-0.5 rotate-180`} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
        <path d={outerRib} strokeWidth="1.6" />
        <path d={innerRib} strokeWidth="1" opacity="0.7" />
        <ellipse cx="6.2" cy="6.2" rx="2.6" ry="1.6" transform="rotate(-45 6.2 6.2)" fill="currentColor" stroke="none" />
      </svg>
    </>
  );
}

/**
 * Asuryani Rune & orbital Webway halo watermark for Aeldari headers and empty states.
 */
export function AeldariWatermark({
  className = "h-36 w-36",
}: {
  roomId?: string;
  className?: string;
}) {
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <ellipse cx="60" cy="60" rx="50" ry="30" transform="rotate(-30 60 60)" stroke="currentColor" strokeWidth="1.4" />
      <ellipse cx="60" cy="60" rx="50" ry="30" transform="rotate(30 60 60)" stroke="currentColor" strokeWidth="1.4" />
      <path d="M60 14 L84 96 H36 Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <ellipse cx="60" cy="66" rx="8" ry="14" fill="currentColor" />
      <path d="M60 14 V52 M42 74 H78" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** Aeldari — Craftworld Rune */
export function AeldariRune({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3 L18 19 H6 Z" />
      <circle cx="12" cy="13" r="2.5" />
      <path d="M12 3 V10.5" />
    </svg>
  );
}

export function AeldariBookmark() {
  return (
    <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
      <path d="M7 1.2 C9.8 3.6 10.8 6.8 10.4 10.2 L7 14.8 L3.6 10.2 C3.2 6.8 4.2 3.6 7 1.2 Z" fill="var(--desk-cloth)" fillOpacity="0.85" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <ellipse cx="7" cy="7.2" rx="1.8" ry="3" fill="var(--desk-cloth-ink)" />
    </svg>
  );
}

const AELDARI_EPIGRAPHS = [
  "Walk one Path with your whole mind, lest distraction claim your spirit.",
  "See the skein of fate clearly before you pluck a single thread.",
  "Precision is the blade that spares a thousand needless blows.",
  "What the Bonesinger shapes in patience endures across the stars.",
  "Move like starlight through the Webway: swift, deliberate, and unseen.",
  "The hasty hand shatters the crystal; the steady hand sings it whole.",
  "Guard your focus as a Craftworld guards its Infinity Circuit.",
  "Every strand of the future bends to the one who prepares in silence.",
  "Do not waste an hour on noise when a single clean stroke decides the outcome.",
  "Let the Seer Council weigh the omens; then act without hesitation.",
  "Discipline is the armour that keeps the hunger of the void at bay.",
  "A master of the Path knows when to strike and when to let the storm pass.",
  "Shape the work until nothing superfluous remains — only grace and edge.",
  "Remember the Fall: excess ruins, mastery preserves.",
  "Trace the runes in order, and the distant gate will open cleanly.",
  "Calm water reflects the starfield; quiet your mind and see the answer.",
  "One deliberate step along the true strand outweighs a hundred blind sprints.",
  "Honor the craft in small details, for they hold the greater design together.",
  "Let your work sing like wraithbone — light, exact, and unbroken.",
  "The future is not given to us. It is chosen, strand by careful strand.",
] as const;

export const aeldariManifest: FactionSkinManifest = {
  id: "aeldari",
  category: "xenos",
  frameId: "wraithbone-spire",
  patinaMaterial: "marble",
  crestAssetId: "aeldari",
  ceremonySealId: "compass-medallion",
  label: "Aeldari",
  gist: "Webway obsidian, curved Craftworld wraithbone, and spiritstone cabochons.",
  swatch: "#3b82f6",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Craftworld",
  subFactionDescription: "Choose an Asuryani Craftworld to tune wraithbone, Webway obsidian, and spiritstone accents.",
  defaultSubFaction: "ulthwe",
  subFactions: [
    {
      id: "ulthwe",
      label: "Ulthwé",
      gist: "Webway obsidian, bone ivory, and Seer Council teal.",
      swatch: "#1c222a",
    },
    {
      id: "biel-tan",
      label: "Biel-Tan",
      gist: "Swordwind porcelain wraithbone and verdant thorn emerald.",
      swatch: "#146840",
    },
    {
      id: "saim-hann",
      label: "Saim-Hann",
      gist: "Wild Host Mephiston scarlet, Corax ivory, and gold trim.",
      swatch: "#991115",
    },
    {
      id: "alaitoc",
      label: "Alaitoc",
      gist: "Ranger twilight sapphire, astral bone, and golden runes.",
      swatch: "#214e82",
    },
  ],
  geometry: {
    radius: "8px",
    bookmarkShape: "spiritstone-ribbon",
    sealShape: "spiritstone-cabochon",
    motionProfile: "webway-glide",
  },
  sealClass: "rounded-full",
  coats: {
    home: "Craftworld",
    focus: "Path",
    boards: "Seer",
    "writing-desk": "Bonesinger",
    library: "Circuit",
    chat: "Webway",
    calendar: "Strand",
  },
  epigraphs: AELDARI_EPIGRAPHS,
  Emblem: AeldariRune,
  Bookmark: AeldariBookmark,
  Crest: AeldariCrest,
  MastheadOrnament: AeldariMastheadSpire,
  Divider: AeldariDivider,
  Corners: AeldariCorners,
  Watermark: AeldariWatermark,
  roomIcons: {
    home: AeldariCraftworldIcon,
    focus: AeldariPathIcon,
    boards: AeldariSeerIcon,
    "writing-desk": AeldariBonesingerIcon,
    library: AeldariCircuitIcon,
    chat: AeldariWebwayIcon,
    calendar: AeldariStrandIcon,
  },
};

export const AELDARI_PACK = aeldariManifest;
