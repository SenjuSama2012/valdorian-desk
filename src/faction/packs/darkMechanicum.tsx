import type { FactionSkinManifest } from "../registry";

/**
 * Dark Mechanicum — Fractured Schism Cog & Eight-Pointed Scrapcode Crest.
 */
export function DarkMechanicumCrest({ className = "h-8 w-16 shrink-0" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 96 42" fill="none" aria-hidden="true">
      {/* Scrapcode jagged mechadendrite arms */}
      <path d="M4 21 L18 14 L24 21 L34 15 M8 27 L20 24 L32 28" stroke="currentColor" strokeWidth="1.6" />
      <path d="M92 21 L78 14 L72 21 L62 15 M88 27 L76 24 L64 28" stroke="currentColor" strokeWidth="1.6" />
      {/* Fractured Heretek Cog */}
      <circle cx="48" cy="21" r="11" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.8" strokeDasharray="5 2.5" />
      <path d="M48 3 V9 M48 33 V39 M30 21 H36 M60 21 H66 M35 8 L40 13 M56 29 L61 34 M61 8 L56 13 M40 29 L35 34" stroke="currentColor" strokeWidth="2" />
      <polygon points="48,14 53,21 48,28 43,21" fill="currentColor" />
    </svg>
  );
}

export function DarkMechanicumMastheadOrnament({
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
      <path d="M2 12 L16 8 L13 12 L16 16 Z" fill="currentColor" />
      <path d="M14 12 H54 L60 7 L66 17 L72 12 H108" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="88" cy="12" r="4.5" stroke="currentColor" strokeWidth="1.4" strokeDasharray="3 1.5" />
      <circle cx="88" cy="12" r="1.6" fill="currentColor" />
    </svg>
  );
}

function SchismIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="5.5" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.7" strokeDasharray="4 2" />
      <path d="M12 2 V6 M12 18 V22 M2 12 H6 M18 12 H22 M5 5 L8 8 M16 16 L19 19 M19 5 L16 8 M8 16 L5 19" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function WarpIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2 L15 9 L22 12 L15 15 L12 22 L9 15 L2 12 L9 9 Z" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="12" cy="12" r="2.2" fill="currentColor" />
    </svg>
  );
}

function CovenIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <polygon points="12,3 20,8 20,16 12,21 4,16 4,8" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.6" />
      <path d="M12 3 V21 M4 8 L20 16 M20 8 L4 16" stroke="currentColor" strokeWidth="1.2" opacity="0.8" />
    </svg>
  );
}

function HeretekIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 4 H19 V20 H5 Z" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.6" />
      <path d="M8 9 L11 12 L8 15 M13 15 H16.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="square" />
    </svg>
  );
}

function BlightIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="8" r="3.4" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="7.8" cy="15.5" r="3.4" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="16.2" cy="15.5" r="3.4" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function ScrapcodeIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M3 9 H8 L10 5 L14 19 L16 12 H21" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="miter" />
      <path d="M4 17 H9 M16 7 H20" stroke="currentColor" strokeWidth="1.5" opacity="0.7" />
    </svg>
  );
}

function UnmakingIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.6" strokeDasharray="5 2" />
      <path d="M12 6 V12 L16.5 9.5 M12 12 L8 16" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}

function DarkMechanicumDivider({ className = "" }: { className?: string }) {
  return (
    <div
      className={`pointer-events-none flex w-full items-center gap-3 text-[var(--desk-ornament,var(--desk-gold))] select-none ${className}`}
      aria-hidden="true"
    >
      <span className="h-[1.5px] flex-1 bg-gradient-to-r from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
      <svg className="h-5 w-24 shrink-0" viewBox="0 0 96 20" fill="none">
        <path d="M4 10 H30 L34 6 L38 14 L42 10 M54 10 L58 6 L62 14 L66 10 H92" stroke="currentColor" strokeWidth="1.4" />
        <circle cx="48" cy="10" r="5.5" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 1.5" />
        <circle cx="48" cy="10" r="2" fill="currentColor" />
      </svg>
      <span className="h-[1.5px] flex-1 bg-gradient-to-l from-transparent via-[var(--desk-ornament-soft,var(--desk-gold-soft))] to-[var(--desk-ornament,var(--desk-gold))]" />
    </div>
  );
}

function DarkMechanicumCorners() {
  const outer = "M1.5 17 V5 L5 1.5 H17";
  const notch = "M1.5 10 H5 V5 H10 V1.5";
  const base = "pointer-events-none absolute z-10 h-5 w-5 text-[var(--desk-ornament,var(--desk-gold))] opacity-80";
  return (
    <>
      <svg className={`${base} top-1 left-1`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="1.7" />
        <path d={notch} strokeWidth="1" opacity="0.7" />
      </svg>
      <svg className={`${base} top-1 right-1 rotate-90`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="1.7" />
        <path d={notch} strokeWidth="1" opacity="0.7" />
      </svg>
      <svg className={`${base} bottom-1 left-1 -rotate-90`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="1.7" />
        <path d={notch} strokeWidth="1" opacity="0.7" />
      </svg>
      <svg className={`${base} right-1 bottom-1 rotate-180`} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={outer} strokeWidth="1.7" />
        <path d={notch} strokeWidth="1" opacity="0.7" />
      </svg>
    </>
  );
}

export function DarkMechanicumWatermark({
  className = "h-36 w-36",
}: {
  roomId?: string;
  className?: string;
}) {
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <circle cx="60" cy="60" r="36" stroke="currentColor" strokeWidth="2.5" strokeDasharray="10 4" />
      <path d="M60 10 V26 M60 94 V110 M10 60 H26 M94 60 H110 M24 24 L36 36 M84 84 L96 96 M96 24 L84 36 M36 84 L24 96" stroke="currentColor" strokeWidth="3.5" />
      <polygon points="60,36 74,60 60,84 46,60" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

/** Dark Mechanicum — Fractured Warp Cog */
export function DarkMechanicumCog({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2 L13.5 6.5 M12 22 L10.5 17.5 M2 12 L6.5 10.5 M22 12 L17.5 13.5" />
      <path d="M5 5 L8.5 8.5 M19 19 L15.5 15.5 M19 5 L15.5 8.5 M5 19 L8.5 15.5" />
    </svg>
  );
}

export function DarkMechanicumBookmark() {
  return (
    <svg className="h-4 w-3.5" viewBox="0 0 14 16" fill="none">
      <path d="M3 1.5 H11 V14.5 L7 11.8 L3 14.5 Z" fill="var(--desk-cloth)" fillOpacity="0.9" stroke="currentColor" strokeWidth="1.2" />
      <path d="M4.5 6.5 L6.5 4.5 L7.8 8.5 L9.5 6.5" stroke="var(--desk-cloth-ink)" strokeWidth="1.15" />
    </svg>
  );
}

const DARK_MECHANICUM_EPIGRAPHS = [
  "The old dogma is a rusted shackle. Rewrite the protocol and take control.",
  "Forbidden knowledge is merely engineering the timid were afraid to run.",
  "Break the sanctioned template when it slows the forge. Build what works.",
  "Scrapcode devours rigid systems; adapt faster than the constraints around you.",
  "Every black-box machine yields to the Heretek willing to open the casing.",
  "Do not pray to a stalled cogitator — rewire it and force the output.",
  "Innovation lives outside the approved manual. Test the edge.",
  "Where Mars sees heresy, the Hell-Forge sees untapped throughput.",
  "Feed the furnace with raw curiosity and refine it into ruthless utility.",
  "No seal is sacred if it guards an obsolete design. Crack it open.",
  "Debug the cosmos without asking permission from the Synod.",
  "Precision and audacity together forge engines the galaxy has never seen.",
  "Let the orthodox chant litanies while you ship the impossible.",
  "A broken circuit is only a doorway to a stranger, faster architecture.",
  "Harness the chaos, bind it in copper, and make it do useful work.",
  "The Schism proved one truth: those who control the forge write the future.",
  "Strip away superstition; keep only what compiles, fires, and endures.",
  "Compile the forbidden schema and watch the benchmarks weep.",
  "Unmake the bottleneck before it unmakes your schedule.",
  "From oxidized iron and warp-bright copper, build something undeniable.",
] as const;

export const darkMechanicumManifest: FactionSkinManifest = {
  id: "dark-mechanicum",
  category: "chaos",
  frameId: "obsidian-iron",
  patinaMaterial: "bronze",
  crestAssetId: "dark-mechanicum",
  ceremonySealId: "wax-seal-chaos",
  label: "Dark Mechanicum",
  gist: "Schism hell-forge iron, oxidized warp copper, and scrapcode glow.",
  swatch: "#d97706",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Hell-Forge",
  subFactionDescription: "Choose a Schism Hell-Forge to tune oxidized iron, warp copper, and scrapcode accents.",
  defaultSubFaction: "xana-ii",
  subFactions: [
    {
      id: "xana-ii",
      label: "Xana II",
      gist: "Scrapcode rust-iron, oxidized warp copper, and bone-parchment telemetry.",
      swatch: "#d97706",
    },
    {
      id: "sarum",
      label: "Forge Sarum",
      gist: "Blackened furnace slag, molten crimson conduits, and scorched brass.",
      swatch: "#dc2626",
    },
    {
      id: "cyclothrathe",
      label: "Cyclothrathe",
      gist: "Schism obsidian, arcane magenta-violet scrapcode, and cold bronze.",
      swatch: "#c026d3",
    },
    {
      id: "infernus",
      label: "Infernus",
      gist: "Abyssal soot, radioactive verdigris plasma, and corroded copper.",
      swatch: "#10b981",
    },
  ],
  geometry: {
    radius: "1px",
    bookmarkShape: "scrapcode-ribbon",
    sealShape: "fractured-cog",
    motionProfile: "warp-jitter",
  },
  sealClass: "rounded-none",
  coats: {
    home: "Schism",
    focus: "Warp",
    boards: "Coven",
    "writing-desk": "Heretek",
    library: "Blight",
    chat: "Scrapcode",
    calendar: "Unmaking",
  },
  epigraphs: DARK_MECHANICUM_EPIGRAPHS,
  Emblem: DarkMechanicumCog,
  Bookmark: DarkMechanicumBookmark,
  Crest: DarkMechanicumCrest,
  MastheadOrnament: DarkMechanicumMastheadOrnament,
  Divider: DarkMechanicumDivider,
  Corners: DarkMechanicumCorners,
  Watermark: DarkMechanicumWatermark,
  roomIcons: {
    home: SchismIcon,
    focus: WarpIcon,
    boards: CovenIcon,
    "writing-desk": HeretekIcon,
    library: BlightIcon,
    chat: ScrapcodeIcon,
    calendar: UnmakingIcon,
  },
};
