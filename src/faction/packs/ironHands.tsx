import type { FactionSkinManifest } from "../registry";

/**
 * Iron Hands — Medusa Iron Gauntlet framed by Clan-Cog armor plates.
 */
export function IronHandsCrest({ className = "h-8 w-16 shrink-0" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 96 42" fill="none" aria-hidden="true">
      {/* Left & right armored hydraulic struts */}
      <path d="M6 12 H30 L34 18 H10 Z M10 23 H34 L30 29 H6 Z" fill="currentColor" opacity="0.85" />
      <path d="M90 12 H66 L62 18 H86 Z M86 23 H62 L66 29 H90 Z" fill="currentColor" opacity="0.85" />
      {/* Hexagonal Medusan Cog-Plate */}
      <polygon points="48,3 60,10 60,32 48,39 36,32 36,10" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.8" />
      {/* Raised Iron Gauntlet */}
      <path d="M42 20 V11 H44.5 V20 M45.5 20 V9 H48 V20 M49 20 V10 H51.5 V20 M52.5 20 V13 H55 V20" fill="currentColor" />
      <path d="M41.5 20.5 H55.5 V28.5 L52 32.5 H45 L41.5 28.5 Z" fill="currentColor" />
      <rect x="46" y="24" width="5" height="3" fill="var(--desk-bg)" />
    </svg>
  );
}

export function IronHandsMastheadOrnament({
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
      <path d="M2 12 H96" stroke="currentColor" strokeWidth="1.6" />
      <rect x="10" y="9" width="8" height="6" fill="currentColor" />
      <rect x="26" y="10" width="5" height="4" fill="currentColor" opacity="0.75" />
      <polygon points="62,6 76,6 82,12 76,18 62,18 56,12" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.4" />
      <rect x="66" y="10" width="6" height="4" fill="currentColor" />
      <path d="M90 7 H106 L110 12 L106 17 H90 Z" fill="currentColor" />
    </svg>
  );
}

function MedusaIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <polygon points="12,2.2 20,6.8 20,17.2 12,21.8 4,17.2 4,6.8" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.7" />
      <path d="M8.5 11.5 V7.5 M11 11.5 V6.2 M13.5 11.5 V7 M16 11.5 V8.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="square" />
      <path d="M8.5 12 H16 V16.2 L14 18 H10.5 L8.5 16.2 Z" fill="currentColor" />
    </svg>
  );
}

function GorgonIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.7" />
      <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.7" />
      <path d="M12 2 V6 M12 18 V22 M2 12 H6 M18 12 H22" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

function ClanIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 5 H20 V19 H4 Z" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.7" />
      <path d="M9.5 5 V19 M14.5 5 V19 M4 10 H20" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function FatherIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M6 3.5 H18 V20.5 H6 Z" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.7" />
      <path d="M9 8 H15 M9 12 H15 M9 16 H13" stroke="currentColor" strokeWidth="1.6" />
      <rect x="14.5" y="14.5" width="2" height="2" fill="currentColor" />
    </svg>
  );
}

function VaultIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3.5" y="4.5" width="17" height="15" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.7" />
      <circle cx="12" cy="12" r="3.6" stroke="currentColor" strokeWidth="1.6" />
      <path d="M12 8.4 V15.6 M8.4 12 H15.6" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function SignalIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M3 13 H7 L9.5 6.5 L13.5 17.5 L16 11 H21" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="miter" />
      <rect x="3" y="18.5" width="18" height="1.8" fill="currentColor" opacity="0.6" />
    </svg>
  );
}

function CouncilIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <polygon points="12,3 19.5,7.5 19.5,16.5 12,21 4.5,16.5 4.5,7.5" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.6" />
      <path d="M12 7.5 V12 L15.5 14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" />
    </svg>
  );
}

function IronHandsDivider({ className = "" }: { className?: string }) {
  return (
    <div
      className={`pointer-events-none flex w-full items-center gap-3 text-[var(--desk-ornament,var(--desk-gold))] select-none ${className}`}
      aria-hidden="true"
    >
      <span className="h-[1.5px] flex-1 bg-gradient-to-r from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
      <svg className="h-5 w-24 shrink-0" viewBox="0 0 96 20" fill="none">
        <path d="M4 10 H34 M62 10 H92" stroke="currentColor" strokeWidth="1.6" />
        <rect x="34" y="7" width="6" height="6" fill="currentColor" />
        <rect x="56" y="7" width="6" height="6" fill="currentColor" />
        <polygon points="48,3 54,10 48,17 42,10" fill="currentColor" />
      </svg>
      <span className="h-[1.5px] flex-1 bg-gradient-to-l from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
    </div>
  );
}

function IronHandsCorners() {
  const outer = "M1.5 17 V1.5 H17";
  const base = "pointer-events-none absolute z-10 h-5 w-5 text-[var(--desk-ornament,var(--desk-gold))] opacity-80";
  return (
    <>
      <svg className={`${base} top-1 left-1`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="2" />
        <rect x="4" y="4" width="3" height="3" fill="currentColor" stroke="none" />
      </svg>
      <svg className={`${base} top-1 right-1 rotate-90`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="2" />
        <rect x="4" y="4" width="3" height="3" fill="currentColor" stroke="none" />
      </svg>
      <svg className={`${base} bottom-1 left-1 -rotate-90`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="2" />
        <rect x="4" y="4" width="3" height="3" fill="currentColor" stroke="none" />
      </svg>
      <svg className={`${base} right-1 bottom-1 rotate-180`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="2" />
        <rect x="4" y="4" width="3" height="3" fill="currentColor" stroke="none" />
      </svg>
    </>
  );
}

export function IronHandsWatermark({
  className = "h-36 w-36",
}: {
  roomId?: string;
  className?: string;
}) {
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <polygon points="60,10 104,35 104,85 60,110 16,85 16,35" stroke="currentColor" strokeWidth="2" />
      <polygon points="60,22 92,40 92,80 60,98 28,80 28,40" stroke="currentColor" strokeWidth="1.2" />
      <path d="M44 58 V34 H50 V58 M52 58 V28 H58 V58 M60 58 V30 H66 V58 M68 58 V38 H74 V58" fill="currentColor" />
      <path d="M42 60 H76 V80 L68 90 H50 L42 80 Z" fill="currentColor" />
    </svg>
  );
}

/** Iron Hands — Gauntlet / Cog */
export function IronGauntlet({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 11 V6 M10 11 V4 M13 11 V5 M16 11 V7" />
      <path d="M7 11 H17 V17 C17 19.2 15.2 21 13 21 H11 C8.8 21 7 19.2 7 17 Z" />
    </svg>
  );
}

export function IronHandsBookmark() {
  return (
    <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
      <path d="M2.5 1.5 H11.5 V12.5 L7 15 L2.5 12.5 Z" fill="var(--desk-cloth)" fillOpacity="0.9" stroke="currentColor" strokeWidth="1.2" />
      <rect x="5" y="4.5" width="4" height="4" stroke="var(--desk-cloth-ink)" strokeWidth="1.1" />
    </svg>
  );
}

const IRON_HANDS_EPIGRAPHS = [
  "The flesh is weak, but deeds endure.",
  "Discard what falters; reinforce what holds. Begin the sequence.",
  "Iron does not tire, does not negotiate, and does not forgive sloth.",
  "Emotion is thermal waste. Vent it and return to the anvil.",
  "From Medusa's ash we forged wills harder than ceramite. Match that standard.",
  "Measure twice, weld once, and never tolerate a sloppy seam.",
  "A flawed plan is a cracked chassis. Strip it down and rebuild it stronger.",
  "The Gorgon demanded perfection without complaint. Deliver it.",
  "Calculate the load, lock the hydraulics, and push through the resistance.",
  "Weakness begs for tomorrow; cold iron finishes the work today.",
  "Every hesitation is corrosion. Grind it off before it spreads.",
  "Trust the logic of steel, the weight of the hammer, and the record of results.",
  "Replace comfort with capability until nothing in this room can slow you.",
  "The Iron Council does not praise effort — it audits completion.",
  "Let the furnace burn away your excuses until only clean metal remains.",
  "Precision is mercy to the machine and ruin to the enemy.",
  "Stand unmoved beneath the pressure; that is how armor is proofed.",
  "No shortcut survives a Medusan winter. Do the work properly.",
  "Audit your tools, tighten every bolt, and execute the next directive.",
  "By iron and calculation, the Clan prevails.",
] as const;

export const ironHandsManifest: FactionSkinManifest = {
  id: "iron-hands",
  category: "loyalist-astartes",
  frameId: "obsidian-iron",
  patinaMaterial: "bronze",
  crestAssetId: "iron-hands",
  ceremonySealId: "wax-seal-imperial",
  label: "Iron Hands",
  gist: "Forged Medusa black-iron, gunmetal slate, and bionic emerald discipline.",
  swatch: "#34d399",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Clan Company",
  subFactionDescription: "Choose a Medusan Clan Company to tune cold iron, gunmetal slate, and bionic optic accents.",
  defaultSubFaction: "avernii",
  subFactions: [
    {
      id: "avernii",
      label: "Clan Avernii",
      gist: "Medusan black-iron, brushed steel trim, and bionic emerald optics.",
      swatch: "#34d399",
    },
    {
      id: "raukaan",
      label: "Clan Raukaan",
      gist: "Armored gunmetal, tempered copper-brass conduits, and cold slate.",
      swatch: "#c2874b",
    },
    {
      id: "garrsak",
      label: "Clan Garrsak",
      gist: "Storm-forged titanium, cobalt sensor telemetry, and rigid iron plate.",
      swatch: "#38bdf8",
    },
    {
      id: "kaargul",
      label: "Clan Kaargul",
      gist: "Deep forge-obsidian, crimson targeter lenses, and heavy machined steel.",
      swatch: "#dc2626",
    },
  ],
  geometry: {
    radius: "1px",
    bookmarkShape: "bionic-plate",
    sealShape: "iron-hex-rivet",
    motionProfile: "piston-lock",
  },
  sealClass: "rounded-none",
  coats: {
    home: "Medusa",
    focus: "Gorgon",
    boards: "Clan",
    "writing-desk": "Father",
    library: "Vault",
    chat: "Signal",
    calendar: "Council",
  },
  epigraphs: IRON_HANDS_EPIGRAPHS,
  Emblem: IronGauntlet,
  Bookmark: IronHandsBookmark,
  Crest: IronHandsCrest,
  MastheadOrnament: IronHandsMastheadOrnament,
  Divider: IronHandsDivider,
  Corners: IronHandsCorners,
  Watermark: IronHandsWatermark,
  roomIcons: {
    home: MedusaIcon,
    focus: GorgonIcon,
    boards: ClanIcon,
    "writing-desk": FatherIcon,
    library: VaultIcon,
    chat: SignalIcon,
    calendar: CouncilIcon,
  },
};
