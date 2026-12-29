import type { FactionSkinManifest } from "../registry";

/**
 * Black Sword & Maltese Cross crest flanked by iron crusade chains for the Black Templars sidebar.
 */
export function BlackTemplarsCrest({ className = "h-8 w-16 shrink-0" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 96 42"
      fill="none"
      aria-hidden="true"
    >
      {/* Left & right iron chain links */}
      <rect x="5" y="18" width="9" height="6" rx="2" stroke="currentColor" strokeWidth="1.6" />
      <rect x="12" y="19.5" width="9" height="3" rx="1.2" fill="currentColor" />
      <rect x="19" y="18" width="9" height="6" rx="2" stroke="currentColor" strokeWidth="1.6" />
      <rect x="82" y="18" width="9" height="6" rx="2" stroke="currentColor" strokeWidth="1.6" />
      <rect x="75" y="19.5" width="9" height="3" rx="1.2" fill="currentColor" />
      <rect x="68" y="18" width="9" height="6" rx="2" stroke="currentColor" strokeWidth="1.6" />
      {/* Central Maltese Cross */}
      <path
        d="M39 5 L48 16 L57 5 L53 9 L48 7.5 L43 9 Z"
        fill="currentColor"
      />
      <path
        d="M39 37 L48 26 L57 37 L53 33 L48 34.5 L43 33 Z"
        fill="currentColor"
      />
      <path
        d="M31 12 L42 21 L31 30 L35 26 L33.5 21 L35 16 Z"
        fill="currentColor"
      />
      <path
        d="M65 12 L54 21 L65 30 L61 26 L62.5 21 L61 16 Z"
        fill="currentColor"
      />
      {/* Upright Black Sword */}
      <path d="M48 2 L50.4 7 V34 L48 39.5 L45.6 34 V7 Z" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="1.3" />
      <path d="M41.5 14 H54.5" stroke="currentColor" strokeWidth="2.2" />
    </svg>
  );
}

/**
 * Chained crusade blade & iron Maltese boss flanking the Black Templars room masthead.
 */
export function BlackTemplarsMastheadChain({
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
      {/* Outward sword tip & chained rail */}
      <path d="M2 12 L14 8.5 L12 12 L14 15.5 Z" fill="currentColor" />
      <path d="M12 12 H76" stroke="currentColor" strokeWidth="1.5" />
      <rect x="22" y="9" width="10" height="6" rx="2" stroke="currentColor" strokeWidth="1.4" />
      <rect x="38" y="9" width="10" height="6" rx="2" stroke="currentColor" strokeWidth="1.4" />
      <rect x="54" y="9" width="10" height="6" rx="2" stroke="currentColor" strokeWidth="1.4" />
      {/* Iron Maltese Cross beside room title */}
      <path
        d="M84 4 L92 10.5 L100 4 L96 12 L100 20 L92 13.5 L84 20 L88 12 Z"
        fill="currentColor"
      />
      <rect x="104" y="9.5" width="5" height="5" fill="currentColor" opacity="0.8" />
    </svg>
  );
}

/** Crusade — Battle-barge chapel keep with Maltese cross */
function TemplarsCrusadeIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4 20.5 V8.5 L12 3 L20 8.5 V20.5 Z"
        fill="currentColor"
        fillOpacity="0.2"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="miter"
      />
      <path d="M9.5 8.5 L12 12 L14.5 8.5 H9.5 Z M9.5 17.5 L12 14 L14.5 17.5 H9.5 Z M7.5 10.5 L11 13 L7.5 15.5 V10.5 Z M16.5 10.5 L13 13 L16.5 15.5 V10.5 Z" fill="currentColor" />
    </svg>
  );
}

/** Vow — Chained Black Sword upright */
function TemplarsVowIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2 L14.5 6 V16.5 H9.5 V6 Z" fill="currentColor" fillOpacity="0.24" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="miter" />
      <path d="M6.5 16.5 H17.5 M12 16.5 V22 M9.5 22 H14.5" stroke="currentColor" strokeWidth="1.9" />
      <path d="M6 9.5 H9.5 M14.5 12.5 H18" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/** Marshal — Heraldic crusade shield with Maltese cross */
function TemplarsMarshalIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4.5 3.5 H19.5 V13 C19.5 17.5 15.8 20.5 12 22 C8.2 20.5 4.5 17.5 4.5 13 Z"
        fill="currentColor"
        fillOpacity="0.2"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="miter"
      />
      <path d="M10 6.5 L12 10.5 L14 6.5 H10 Z M10 16.5 L12 12.5 L14 16.5 H10 Z M7.5 9.5 L11 11.5 L7.5 13.5 V9.5 Z M16.5 9.5 L13 11.5 L16.5 13.5 V9.5 Z" fill="currentColor" />
    </svg>
  );
}

/** Oath — Wax-sealed oath parchment */
function TemplarsOathIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M5 3 H19 V17 L15 21 H5 Z"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="miter"
      />
      <path d="M8 7.5 H16 M8 11 H14" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="14.5" cy="15.5" r="2.2" fill="currentColor" />
      <path d="M13.5 17.5 V21 M15.5 17.5 V20" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

/** Reliquary — Iron reliquary casket */
function TemplarsReliquaryIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4 9 L12 3.5 L20 9 V20 H4 Z"
        fill="currentColor"
        fillOpacity="0.2"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="miter"
      />
      <path d="M4 9 H20 M12 11 V18 M9 14.5 H15" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}

/** Chapter — Chaplain iron crozius / bell */
function TemplarsChapterIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="8.5" r="4.5" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.6" />
      <path d="M12 2.5 V21.5 M6 8.5 H18 M9 21.5 H15" stroke="currentColor" strokeWidth="1.7" />
      <circle cx="12" cy="8.5" r="1.6" fill="currentColor" />
    </svg>
  );
}

/** Campaign — Crusade war-banner */
function TemplarsCampaignIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 2.5 V21.5" stroke="currentColor" strokeWidth="1.9" />
      <path
        d="M5 4 H19.5 L16.5 9.5 L19.5 15 H5 Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="miter"
      />
      <path d="M10.5 6.8 V12.2 M8 9.5 H13" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function BlackTemplarsDivider({ className = "" }: { className?: string }) {
  return (
    <div
      className={`pointer-events-none flex w-full items-center gap-3 text-[var(--desk-ornament,var(--desk-gold))] select-none ${className}`}
      aria-hidden="true"
    >
      <span className="h-[1.5px] flex-1 bg-gradient-to-r from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
      <svg className="h-5 w-24 shrink-0" viewBox="0 0 96 20" fill="none">
        {/* Iron chains left & right */}
        <rect x="4" y="7.5" width="9" height="5" rx="1.8" stroke="currentColor" strokeWidth="1.4" />
        <rect x="16" y="7.5" width="9" height="5" rx="1.8" stroke="currentColor" strokeWidth="1.4" />
        <rect x="28" y="7.5" width="9" height="5" rx="1.8" stroke="currentColor" strokeWidth="1.4" />
        <rect x="59" y="7.5" width="9" height="5" rx="1.8" stroke="currentColor" strokeWidth="1.4" />
        <rect x="71" y="7.5" width="9" height="5" rx="1.8" stroke="currentColor" strokeWidth="1.4" />
        <rect x="83" y="7.5" width="9" height="5" rx="1.8" stroke="currentColor" strokeWidth="1.4" />
        {/* Central Maltese Cross */}
        <path
          d="M42 2 L48 8.5 L54 2 L50.5 10 L54 18 L48 11.5 L42 18 L45.5 10 Z"
          fill="currentColor"
        />
      </svg>
      <span className="h-[1.5px] flex-1 bg-gradient-to-l from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
    </div>
  );
}

/**
 * 22x22 iron-riveted Maltese corner brackets.
 */
function BlackTemplarsCorners() {
  const outerPlate = "M1.5 20.5 V1.5 H20.5";
  const innerBrace = "M5.5 15.5 V5.5 H15.5";
  const cornerBase = "pointer-events-none absolute z-10 h-[22px] w-[22px] text-[var(--desk-ornament,var(--desk-gold))] opacity-85";
  return (
    <>
      <svg className={`${cornerBase} top-0.5 left-0.5`} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinejoin="miter" aria-hidden="true">
        <path d={outerPlate} strokeWidth="2" />
        <path d={innerBrace} strokeWidth="1.1" opacity="0.72" />
        <rect x="7.8" y="7.8" width="2.8" height="2.8" fill="currentColor" stroke="none" />
        <rect x="2.2" y="13.5" width="1.8" height="1.8" fill="currentColor" stroke="none" />
        <rect x="13.5" y="2.2" width="1.8" height="1.8" fill="currentColor" stroke="none" />
      </svg>
      <svg className={`${cornerBase} top-0.5 right-0.5 rotate-90`} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinejoin="miter" aria-hidden="true">
        <path d={outerPlate} strokeWidth="2" />
        <path d={innerBrace} strokeWidth="1.1" opacity="0.72" />
        <rect x="7.8" y="7.8" width="2.8" height="2.8" fill="currentColor" stroke="none" />
        <rect x="2.2" y="13.5" width="1.8" height="1.8" fill="currentColor" stroke="none" />
        <rect x="13.5" y="2.2" width="1.8" height="1.8" fill="currentColor" stroke="none" />
      </svg>
      <svg className={`${cornerBase} bottom-0.5 left-0.5 -rotate-90`} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinejoin="miter" aria-hidden="true">
        <path d={outerPlate} strokeWidth="2" />
        <path d={innerBrace} strokeWidth="1.1" opacity="0.72" />
        <rect x="7.8" y="7.8" width="2.8" height="2.8" fill="currentColor" stroke="none" />
        <rect x="2.2" y="13.5" width="1.8" height="1.8" fill="currentColor" stroke="none" />
        <rect x="13.5" y="2.2" width="1.8" height="1.8" fill="currentColor" stroke="none" />
      </svg>
      <svg className={`${cornerBase} right-0.5 bottom-0.5 rotate-180`} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinejoin="miter" aria-hidden="true">
        <path d={outerPlate} strokeWidth="2" />
        <path d={innerBrace} strokeWidth="1.1" opacity="0.72" />
        <rect x="7.8" y="7.8" width="2.8" height="2.8" fill="currentColor" stroke="none" />
        <rect x="2.2" y="13.5" width="1.8" height="1.8" fill="currentColor" stroke="none" />
        <rect x="13.5" y="2.2" width="1.8" height="1.8" fill="currentColor" stroke="none" />
      </svg>
    </>
  );
}

/**
 * Maltese Cross & Black Sword watermark for Black Templars headers and empty states.
 */
export function BlackTemplarsWatermark({
  className = "h-36 w-36",
}: {
  roomId?: string;
  className?: string;
}) {
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <rect x="12" y="12" width="96" height="96" stroke="currentColor" strokeWidth="1.8" />
      <rect x="20" y="20" width="80" height="80" stroke="currentColor" strokeWidth="1" strokeDasharray="6 4" />
      <path d="M36 22 L60 52 L84 22 L72 34 L60 28 L48 34 Z" fill="currentColor" />
      <path d="M36 98 L60 68 L84 98 L72 86 L60 92 L48 86 Z" fill="currentColor" />
      <path d="M22 36 L52 60 L22 84 L34 72 L28 60 L34 48 Z" fill="currentColor" />
      <path d="M98 36 L68 60 L98 84 L86 72 L92 60 L86 48 Z" fill="currentColor" />
      <path d="M60 12 V108 M44 38 H76" stroke="currentColor" strokeWidth="2.4" />
    </svg>
  );
}

/** Black Templars — Maltese Cross */
export function TemplarCross({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 3 L12 10 L15 3 H9 Z" />
      <path d="M9 21 L12 14 L15 21 H9 Z" />
      <path d="M3 9 L10 12 L3 15 V9 Z" />
      <path d="M21 9 L14 12 L21 15 V9 Z" />
    </svg>
  );
}

export function BlackTemplarsBookmark() {
  return (
    <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
      <path d="M2.5 1.5 H11.5 V14.8 L7 12.2 L2.5 14.8 Z" fill="var(--desk-cloth)" fillOpacity="0.9" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="miter" />
      <path d="M5.2 4.5 L7 6.8 L8.8 4.5 H5.2 Z M5.2 10.2 L7 7.9 L8.8 10.2 H5.2 Z M4.2 5.8 L6.2 7.3 L4.2 8.8 V5.8 Z M9.8 5.8 L7.8 7.3 L9.8 8.8 V5.8 Z" fill="var(--desk-cloth-ink)" />
    </svg>
  );
}

const BLACK_TEMPLARS_EPIGRAPHS = [
  "No pity. No remorse. No fear.",
  "Accept any challenge, no matter the odds.",
  "A vow spoken in the chapel is paid in sweat and iron upon the field.",
  "Chain the weapon to your wrist and never let the task slip from your grasp.",
  "The Eternal Crusade does not pause for comfort or weariness. March on.",
  "Suffer not distraction to live inside this hour.",
  "Hold the breach until the work is broken to your will.",
  "Let cowards bargain with delay; a Templar strikes straight through the obstacle.",
  "Stand with the Marshal's resolve: every objective taken, none abandoned.",
  "Carry the Black Sword with steady hands and an unyielding heart.",
  "We do not wait for easier ground. We conquer the ground beneath our boots.",
  "Abhor the half-measure; finish what you swore to begin.",
  "In the smoke of Helsreach or the quiet of the study, duty stays the same.",
  "Raise the Maltese cross above doubt and drive the campaign forward.",
  "Speak your oath once, then let your relentless labor prove it true.",
  "There is no shelter for sloth aboard an Eternal Crusader.",
  "Break the problem cleanly, seal the record, and advance to the next target.",
  "Iron chains bind the faithful to their calling; wear yours with pride.",
  "When the wall seems unbroken, strike it again until it yields.",
  "Only the finished crusade earns rest — and the crusade is not yet done.",
] as const;

export const blackTemplarsManifest: FactionSkinManifest = {
  id: "black-templars",
  category: "loyalist-astartes",
  frameId: "obsidian-iron",
  patinaMaterial: "vellum",
  crestAssetId: "black-templars",
  ceremonySealId: "wax-seal-imperial",
  label: "Black Templars",
  gist: "Eternal Crusade obsidian plate, iron chains, vow parchment, and Maltese seals.",
  swatch: "#9e1b1b",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Crusade",
  subFactionDescription: "Choose a Black Templars Crusade to tune obsidian plate, iron chains, and oath-parchment accents.",
  defaultSubFaction: "eternal",
  subFactions: [
    {
      id: "eternal",
      label: "Eternal Crusade",
      gist: "Obsidian plate, cold iron chains, bone tabards, and Mephiston crimson.",
      swatch: "#1c1c20",
    },
    {
      id: "armageddon",
      label: "Armageddon Crusade",
      gist: "Scorched umber-black plate, ochre-bronze reliquary iron, and cinder crimson.",
      swatch: "#8f6d1e",
    },
    {
      id: "helsreach",
      label: "Helsreach Crusade",
      gist: "Hive-smoke steel slate, chaplain skull-silver, and cold blood-iron seals.",
      swatch: "#3d4c57",
    },
    {
      id: "declates",
      label: "Declates Crusade",
      gist: "Deep blood-iron obsidian, scarlet heraldry, and rose-steel trim.",
      swatch: "#a6121a",
    },
  ],
  geometry: {
    radius: "1px",
    bookmarkShape: "iron-oath-banner",
    sealShape: "maltese-iron-seal",
    motionProfile: "crusade-snap",
  },
  sealClass: "rounded-[1px]",
  coats: {
    home: "Crusade",
    focus: "Vow",
    boards: "Marshal",
    "writing-desk": "Oath",
    library: "Reliquary",
    chat: "Chapter",
    calendar: "Campaign",
  },
  epigraphs: BLACK_TEMPLARS_EPIGRAPHS,
  Emblem: TemplarCross,
  Bookmark: BlackTemplarsBookmark,
  Crest: BlackTemplarsCrest,
  MastheadOrnament: BlackTemplarsMastheadChain,
  Divider: BlackTemplarsDivider,
  Corners: BlackTemplarsCorners,
  Watermark: BlackTemplarsWatermark,
  roomIcons: {
    home: TemplarsCrusadeIcon,
    focus: TemplarsVowIcon,
    boards: TemplarsMarshalIcon,
    "writing-desk": TemplarsOathIcon,
    library: TemplarsReliquaryIcon,
    chat: TemplarsChapterIcon,
    calendar: TemplarsCampaignIcon,
  },
};

export const BLACK_TEMPLARS_PACK = blackTemplarsManifest;
