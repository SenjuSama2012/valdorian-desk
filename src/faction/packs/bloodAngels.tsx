import type { FactionSkinManifest } from "../registry";

/**
 * Winged Blood-Drop & Sanguinary Halo crest for the Blood Angels sidebar header.
 */
export function BloodAngelsCrest({ className = "h-8 w-16 shrink-0" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 96 42"
      fill="none"
      aria-hidden="true"
    >
      {/* Left angelic pinion wing */}
      <path
        d="M3 8 C15 11 26 14 39 18 L37 22 C24 19 14 16 7 14 Z M9 17 C19 19 28 21 38 24 L36.5 27.5 C26 25.5 18 23.5 13 21.5 Z M17 25.5 C25 27 31 28.5 37.5 30 L36.5 33 C29 31.8 24 30.5 20.5 29 Z"
        fill="currentColor"
      />
      {/* Right angelic pinion wing */}
      <path
        d="M93 8 C81 11 70 14 57 18 L59 22 C72 19 82 16 89 14 Z M87 17 C77 19 68 21 58 24 L59.5 27.5 C70 25.5 78 23.5 83 21.5 Z M79 25.5 C71 27 65 28.5 58.5 30 L59.5 33 C67 31.8 72 30.5 75.5 29 Z"
        fill="currentColor"
      />
      {/* Radiant Sanguinary halo arc */}
      <path d="M38 11 A11 11 0 0 1 58 11" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity="0.85" />
      {/* Central Blood-Drop */}
      <path
        d="M48 6 C53.5 14.5 56 20.5 56 25.5 C56 30.5 52.4 34.5 48 34.5 C43.6 34.5 40 30.5 40 25.5 C40 20.5 42.5 14.5 48 6 Z"
        fill="currentColor"
      />
      <path d="M45.8 22 C45.2 24.5 45.8 27.5 47.4 29.2" stroke="var(--desk-bg)" strokeWidth="1.3" strokeLinecap="round" opacity="0.8" />
    </svg>
  );
}

/**
 * Angelic pinion wing & blood-drop ruby flanking the Blood Angels room masthead.
 */
export function BloodAngelsMastheadWing({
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
      {/* Outward blood-drop tip & fillet */}
      <path d="M2 12 C6 9.5 10 9.5 13 12 C10 14.5 6 14.5 2 12 Z" fill="currentColor" />
      <path d="M13 12 H64" stroke="currentColor" strokeWidth="1.4" />
      <path d="M36 9.5 L41 12 L36 14.5 L31 12 Z" fill="currentColor" opacity="0.75" />
      {/* Sweeping angelic wing beside room title */}
      <path
        d="M58 5 C76 7 92 9 107 11 L104 14 C89 12.5 75 11 63 9.5 Z M66 12 C80 13.5 92 15 104 16.5 L101 19 C89 17.8 78 16.5 70 15.2 Z M75 17.8 C85 18.8 93 19.8 100 20.8 L97 22.5 C90 21.8 83 20.8 78 20 Z"
        fill="currentColor"
      />
    </svg>
  );
}

/** Arx — Arx Angelicum cathedral arch & blood-drop */
function BloodAngelsArxIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4.5 20.5 V10 C4.5 6.2 8 3 12 2.5 C16 3 19.5 6.2 19.5 10 V20.5 Z"
        fill="currentColor"
        fillOpacity="0.2"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path d="M12 7.5 C14.2 11 15 13.2 15 15 C15 16.8 13.7 18.2 12 18.2 C10.3 18.2 9 16.8 9 15 C9 13.2 9.8 11 12 7.5 Z" fill="currentColor" />
    </svg>
  );
}

/** Chalice — Red Grail / Sanguinary Chalice */
function BloodAngelsChaliceIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6 4.5 H18 V8.5 C18 12.2 15.3 14.8 12 14.8 C8.7 14.8 6 12.2 6 8.5 Z"
        fill="currentColor"
        fillOpacity="0.24"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path d="M12 14.8 V20.5 M8 20.5 H16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M12 7.2 C13.2 9.2 13.6 10.4 13.6 11.2 C13.6 12.1 12.9 12.8 12 12.8 C11.1 12.8 10.4 12.1 10.4 11.2 C10.4 10.4 10.8 9.2 12 7.2 Z" fill="currentColor" />
    </svg>
  );
}

/** Host — Winged blood-drop battle standard */
function BloodAngelsHostIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4.5 3.5 H19.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      <path
        d="M6.5 4 V20.5 L12 17 L17.5 20.5 V4 Z"
        fill="currentColor"
        fillOpacity="0.2"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M12 7.2 C13.8 10 14.4 11.6 14.4 12.8 C14.4 14.2 13.3 15.2 12 15.2 C10.7 15.2 9.6 14.2 9.6 12.8 C9.6 11.6 10.2 10 12 7.2 Z" fill="currentColor" />
    </svg>
  );
}

/** Canto — Angelic feather quill & drop */
function BloodAngelsCantoIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M19.5 3.5 C13.5 4.2 8.2 8.8 6.5 16.5 L10 15.5 C15.2 14 19 9.5 19.5 3.5 Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M4.5 20.5 L14.5 9.5 M4.5 20.5 H17.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** Scrolls — Rolled Baalite parchment scrolls */
function BloodAngelsScrollsIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6 4.5 H17.5 C19 4.5 20 5.5 20 7 C20 8.5 19 9.5 17.5 9.5 H16 V19.5 H5.5 C4 19.5 3 18.5 3 17 C3 15.5 4 14.5 5.5 14.5 H7 V4.5 Z"
        fill="currentColor"
        fillOpacity="0.2"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M9.5 9.5 H13.5 M9.5 13 H13.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** Chorus — Sanguinary winged vox halo */
function BloodAngelsChorusIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M2.5 9.5 L8.5 12 L4.5 14.5 L8.8 15.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M21.5 9.5 L15.5 12 L19.5 14.5 L15.2 15.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="12" cy="12" r="3.4" fill="currentColor" fillOpacity="0.25" stroke="currentColor" strokeWidth="1.6" />
      <path d="M8.5 6 A5.5 5.5 0 0 1 15.5 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** Vesper — Evening star & chalice crescent */
function BloodAngelsVesperIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2.5 L13.8 8.2 L19.5 10 L13.8 11.8 L12 17.5 L10.2 11.8 L4.5 10 L10.2 8.2 Z" fill="currentColor" fillOpacity="0.24" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M7.5 18.5 C9 20.2 15 20.2 16.5 18.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="12" cy="10" r="1.5" fill="currentColor" />
    </svg>
  );
}

function BloodAngelsDivider({ className = "" }: { className?: string }) {
  return (
    <div
      className={`pointer-events-none flex w-full items-center gap-3 text-[var(--desk-ornament,var(--desk-gold))] select-none ${className}`}
      aria-hidden="true"
    >
      <span className="h-[1.5px] flex-1 bg-gradient-to-r from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
      <svg className="h-5 w-24 shrink-0" viewBox="0 0 96 20" fill="none">
        <path d="M6 7 C20 9 32 10.5 41 11.5 L39.5 14 C29 13 18 11.5 10 10 Z M15 12.5 C25 13.8 33 14.8 40 15.5 L39 17.5 C31 16.8 23 15.8 18 14.8 Z" fill="currentColor" />
        <path d="M90 7 C76 9 64 10.5 55 11.5 L56.5 14 C67 13 78 11.5 86 10 Z M81 12.5 C71 13.8 63 14.8 56 15.5 L57 17.5 C65 16.8 73 15.8 78 14.8 Z" fill="currentColor" />
        <path d="M48 2 C51.5 7 53 10.5 53 13 C53 15.8 50.8 18 48 18 C45.2 18 43 15.8 43 13 C43 10.5 44.5 7 48 2 Z" fill="currentColor" />
      </svg>
      <span className="h-[1.5px] flex-1 bg-gradient-to-l from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
    </div>
  );
}

/**
 * 22x22 angelic wing & blood-drop corner brackets.
 */
function BloodAngelsCorners() {
  const outerArch = "M1.5 20.5 V6 C1.5 3.2 3.2 1.5 6 1.5 H20.5";
  const wingFiligree = "M5.2 15.5 V7.2 C5.2 6 6 5.2 7.2 5.2 H15.5";
  const dropPath = "M8.8 5.6 C10 7.4 10.4 8.4 10.4 9.2 C10.4 10.1 9.7 10.8 8.8 10.8 C7.9 10.8 7.2 10.1 7.2 9.2 C7.2 8.4 7.6 7.4 8.8 5.6 Z";
  const cornerBase = "pointer-events-none absolute z-10 h-[22px] w-[22px] text-[var(--desk-ornament,var(--desk-gold))] opacity-85";
  return (
    <>
      <svg className={`${cornerBase} top-0.5 left-0.5`} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
        <path d={outerArch} strokeWidth="1.5" />
        <path d={wingFiligree} strokeWidth="1" opacity="0.72" />
        <path d={dropPath} fill="currentColor" stroke="none" />
      </svg>
      <svg className={`${cornerBase} top-0.5 right-0.5 rotate-90`} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
        <path d={outerArch} strokeWidth="1.5" />
        <path d={wingFiligree} strokeWidth="1" opacity="0.72" />
        <path d={dropPath} fill="currentColor" stroke="none" />
      </svg>
      <svg className={`${cornerBase} bottom-0.5 left-0.5 -rotate-90`} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
        <path d={outerArch} strokeWidth="1.5" />
        <path d={wingFiligree} strokeWidth="1" opacity="0.72" />
        <path d={dropPath} fill="currentColor" stroke="none" />
      </svg>
      <svg className={`${cornerBase} right-0.5 bottom-0.5 rotate-180`} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
        <path d={outerArch} strokeWidth="1.5" />
        <path d={wingFiligree} strokeWidth="1" opacity="0.72" />
        <path d={dropPath} fill="currentColor" stroke="none" />
      </svg>
    </>
  );
}

/**
 * Winged Blood-Drop & Sanguinary Halo watermark for Blood Angels headers and empty states.
 */
export function BloodAngelsWatermark({
  className = "h-36 w-36",
}: {
  roomId?: string;
  className?: string;
}) {
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <circle cx="60" cy="60" r="50" stroke="currentColor" strokeWidth="1.4" strokeDasharray="5 5" />
      <path d="M12 44 C28 48 40 52 50 56 L47 63 C35 59 24 56 16 53 Z M18 58 C31 61 40 64 49 67 L47 73 C36 70 28 67 22 64 Z" fill="currentColor" />
      <path d="M108 44 C92 48 80 52 70 56 L73 63 C85 59 96 56 104 53 Z M102 58 C89 61 80 64 71 67 L73 73 C84 70 92 67 98 64 Z" fill="currentColor" />
      <path d="M60 20 C72 38 77 52 77 64 C77 75.5 69.4 85 60 85 C50.6 85 43 75.5 43 64 C43 52 48 38 60 20 Z" fill="currentColor" />
      <path d="M44 96 H76 M60 85 V96" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

/** Blood Angels — Winged Blood-Drop */
export function BloodAngelsDrop({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 4.5 C14.6 8.8 15.5 11.8 15.5 14 C15.5 16.2 13.9 18 12 18 C10.1 18 8.5 16.2 8.5 14 C8.5 11.8 9.4 8.8 12 4.5 Z" />
      <path d="M2.5 9.5 L8.5 12 L4.5 14.8 L8.8 15.6" />
      <path d="M21.5 9.5 L15.5 12 L19.5 14.8 L15.2 15.6" />
    </svg>
  );
}

export function BloodAngelsBookmark() {
  return (
    <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
      <path d="M3 1.5 H11 V14.8 L7 12.4 L3 14.8 Z" fill="var(--desk-cloth)" fillOpacity="0.9" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M7 3.8 C8.5 6.2 9 7.6 9 8.6 C9 9.7 8.1 10.6 7 10.6 C5.9 10.6 5 9.7 5 8.6 C5 7.6 5.5 6.2 7 3.8 Z" fill="var(--desk-cloth-ink)" />
    </svg>
  );
}

const BLOOD_ANGELS_EPIGRAPHS = [
  "By the blood of Sanguinius, rise above the shadow and finish the work.",
  "Grace under fire is not a gift — it is a discipline forged every morning.",
  "Turn the storm within into craft, clarity, and unshakable resolve.",
  "Even on scorched Baal, the Angels shape beauty out of ash and iron.",
  "Hold the chalice steady; let neither rage nor weariness spill your focus.",
  "Honor the Great Angel by leaving this hour finer than you found it.",
  "Wings are meant for ascent, not flight from hard duty. Climb.",
  "Master the Red Thirst of haste; strike cleanly, deliberately, and with nobility.",
  "We are artisans as well as warriors — make the work worthy of the Arx.",
  "When the dark urges you to rush, breathe deep and choose perfection.",
  "Carry the banner of Baal with quiet dignity and relentless follow-through.",
  "Every stroke of the chisel, every line of the ledger, is an act of self-mastery.",
  "Do not surrender the day to chaos; govern your spirit and command the task.",
  "Remember the sacrifice on the Vengeful Spirit — no labor before you is too steep.",
  "Let golden restraint temper crimson zeal until the result shines.",
  "Stand as the Sanguinary Guard stands: radiant, watchful, and unyielding.",
  "Grief and fury are fuel only when bound to a noble purpose.",
  "Lift your eyes to the horizon of Baal and complete the vow you made.",
  "True nobility is keeping your standard high when nobody is watching.",
  "Out of darkness, light; out of struggle, mastery. Begin.",
] as const;

export const bloodAngelsManifest: FactionSkinManifest = {
  id: "blood-angels",
  category: "loyalist-astartes",
  frameId: "auramite-filigree",
  patinaMaterial: "marble",
  crestAssetId: "blood-angels",
  ceremonySealId: "wax-seal-imperial",
  label: "Blood Angels",
  gist: "Arx Angelicum sanguine velvet, Baalite marble, and Sanguinary gold.",
  swatch: "#991115",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Host of Baal",
  subFactionDescription: "Choose a Host of Baal to tune sanguine velvet, auric gold, and Baalite marble accents.",
  defaultSubFaction: "baal-host",
  subFactions: [
    {
      id: "baal-host",
      label: "Baal Host",
      gist: "Mephiston vermillion, Sanguinary gold, and warm Baalite marble.",
      swatch: "#991115",
    },
    {
      id: "sanguinary-guard",
      label: "Sanguinary Guard",
      gist: "Burnished auric gold, angel-wing alabaster, and blood-drop ruby.",
      swatch: "#ceae65",
    },
    {
      id: "death-company",
      label: "Death Company",
      gist: "Abaddon mourning obsidian, bone ash, and arterial scarlet saltire.",
      swatch: "#231f20",
    },
    {
      id: "flesh-tearers",
      label: "Flesh Tearers",
      gist: "Cretacian burgundy, volcanic iron-charcoal, and hammered copper.",
      swatch: "#6a0002",
    },
  ],
  geometry: {
    radius: "4px",
    bookmarkShape: "crimson-stole",
    sealShape: "blood-drop-chalice",
    motionProfile: "elegiac",
  },
  sealClass: "rounded-t-[4px] rounded-b-full",
  coats: {
    home: "Arx",
    focus: "Chalice",
    boards: "Host",
    "writing-desk": "Canto",
    library: "Scrolls",
    chat: "Chorus",
    calendar: "Vesper",
  },
  epigraphs: BLOOD_ANGELS_EPIGRAPHS,
  Emblem: BloodAngelsDrop,
  Bookmark: BloodAngelsBookmark,
  Crest: BloodAngelsCrest,
  MastheadOrnament: BloodAngelsMastheadWing,
  Divider: BloodAngelsDivider,
  Corners: BloodAngelsCorners,
  Watermark: BloodAngelsWatermark,
  roomIcons: {
    home: BloodAngelsArxIcon,
    focus: BloodAngelsChaliceIcon,
    boards: BloodAngelsHostIcon,
    "writing-desk": BloodAngelsCantoIcon,
    library: BloodAngelsScrollsIcon,
    chat: BloodAngelsChorusIcon,
    calendar: BloodAngelsVesperIcon,
  },
};

export const BLOOD_ANGELS_PACK = bloodAngelsManifest;
