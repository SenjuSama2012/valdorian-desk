import { isQuietPaint, type PaintId } from "./look";

type EmblemProps = {
  className?: string;
};

/** Adeptus Custodes — Guardian Spear */
export function Spear({ className }: EmblemProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2 L15.5 8 L12 7 L8.5 8 Z" />
      <path d="M12 7 L12 22" />
      <path d="M9 12 H15" />
    </svg>
  );
}

/** Adeptus Custodes — Imperial Eagle */
export function Eagle({ className }: EmblemProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 15 Q8 6 12 11 Q16 6 21 15" />
      <path d="M12 11 L12 19" />
      <path d="M9 17 L12 20 L15 17" />
    </svg>
  );
}

/** Iron Hands — Gauntlet / Cog */
export function IronGauntlet({ className }: EmblemProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 11 V6 M10 11 V4 M13 11 V5 M16 11 V7" />
      <path d="M7 11 H17 V17 C17 19.2 15.2 21 13 21 H11 C8.8 21 7 19.2 7 17 Z" />
    </svg>
  );
}

/** Necrons — Ankh of the Triarch */
export function NecronAnkh({ className }: EmblemProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="12,3 16,8 12,13 8,8" />
      <path d="M6 13 H18" />
      <path d="M12 13 V21" />
    </svg>
  );
}

/** Aeldari — Craftworld Rune */
export function AeldariRune({ className }: EmblemProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3 L18 19 H6 Z" />
      <circle cx="12" cy="13" r="2.5" />
      <path d="M12 3 V10.5" />
    </svg>
  );
}

/** Drukhari — Kabal Blade */
export function DrukhariBlade({ className }: EmblemProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2 L16 12 L12 22 L8 12 Z" />
      <path d="M5 10 L12 13 L19 10" />
    </svg>
  );
}

/** Black Templars — Maltese Cross */
export function TemplarCross({ className }: EmblemProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 3 L12 10 L15 3 H9 Z" />
      <path d="M9 21 L12 14 L15 21 H9 Z" />
      <path d="M3 9 L10 12 L3 15 V9 Z" />
      <path d="M21 9 L14 12 L21 15 V9 Z" />
    </svg>
  );
}

/** World Eaters — Chain Maw / Fang */
export function WorldEatersCrest({ className }: EmblemProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="7" />
      <path d="M6 12 L9 9 L12 12 L15 9 L18 12" />
      <path d="M8 15 L12 12 L16 15" />
    </svg>
  );
}

/** Adeptus Mechanicus — Opus Machina Cog */
export function MechanicusCog({ className }: EmblemProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3 V6 M12 18 V21 M3 12 H6 M18 12 H21 M5.6 5.6 L7.8 7.8 M16.2 16.2 L18.4 18.4 M18.4 5.6 L16.2 7.8 M7.8 16.2 L5.6 18.4" />
    </svg>
  );
}

/** Dark Mechanicum — Fractured Warp Cog */
export function DarkMechanicumCog({ className }: EmblemProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2 L13.5 6.5 M12 22 L10.5 17.5 M2 12 L6.5 10.5 M22 12 L17.5 13.5" />
      <path d="M5 5 L8.5 8.5 M19 19 L15.5 15.5 M19 5 L15.5 8.5 M5 19 L8.5 15.5" />
    </svg>
  );
}

/** Adeptus Sororitas — Fleur-de-Lis */
export function SororitasFleur({ className }: EmblemProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2.5 C14.5 6.5 14.5 11.5 12 16 C9.5 11.5 9.5 6.5 12 2.5 Z" />
      <path d="M11.5 15.5 C7.5 13 4.5 10.5 5.5 8 C6.5 6.2 9 8.2 10.8 12.5" />
      <path d="M12.5 15.5 C16.5 13 19.5 10.5 18.5 8 C17.5 6.2 15 8.2 13.2 12.5" />
      <path d="M7.5 16 H16.5 M12 16 V21.5" />
    </svg>
  );
}

/** Dark Angels — Winged Sword */
export function DarkAngelsSword({ className }: EmblemProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2.5 V21.5 M8.5 7 H15.5" />
      <path d="M3 9 L9 12 L5 14.5 L9.5 15.5" />
      <path d="M21 9 L15 12 L19 14.5 L14.5 15.5" />
    </svg>
  );
}

/** Blood Angels — Winged Blood-Drop */
export function BloodAngelsDrop({ className }: EmblemProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 4.5 C14.6 8.8 15.5 11.8 15.5 14 C15.5 16.2 13.9 18 12 18 C10.1 18 8.5 16.2 8.5 14 C8.5 11.8 9.4 8.8 12 4.5 Z" />
      <path d="M2.5 9.5 L8.5 12 L4.5 14.8 L8.8 15.6" />
      <path d="M21.5 9.5 L15.5 12 L19.5 14.8 L15.2 15.6" />
    </svg>
  );
}

/** Sisters of Silence — Null Eclipse & Greatblade */
export function SistersOfSilenceBlade({ className }: EmblemProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="6.5" />
      <path d="M12 2.5 V21.5" />
      <path d="M7.5 16.5 L16.5 7.5" />
    </svg>
  );
}

/** Thousand Sons — Prospero Astral Star */
export function ThousandSonsStar({ className }: EmblemProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="7" />
      <path d="M12 2.5 L14 9 L20.5 7 L15.5 12 L20.5 17 L14 15 L12 21.5 L10 15 L3.5 17 L8.5 12 L3.5 7 L10 9 Z" />
    </svg>
  );
}

/**
 * Monochrome `--mark`-tinted faction emblem.
 * Returns null in Quiet/Standard palettes (zero iconography in Quiet mode).
 */
export function FactionEmblem({
  paint,
  className = "emblem text-[var(--mark)]",
}: {
  paint: PaintId;
  className?: string;
}) {
  if (isQuietPaint(paint)) {
    return null;
  }
  switch (paint) {
    case "custodes":
      return <Eagle className={className} />;
    case "sisters-of-silence":
      return <SistersOfSilenceBlade className={className} />;
    case "iron-hands":
      return <IronGauntlet className={className} />;
    case "necrons":
      return <NecronAnkh className={className} />;
    case "aeldari":
      return <AeldariRune className={className} />;
    case "drukhari":
      return <DrukhariBlade className={className} />;
    case "black-templars":
      return <TemplarCross className={className} />;
    case "world-eaters":
      return <WorldEatersCrest className={className} />;
    case "mechanicus":
      return <MechanicusCog className={className} />;
    case "dark-mechanicum":
      return <DarkMechanicumCog className={className} />;
    case "sororitas":
      return <SororitasFleur className={className} />;
    case "dark-angels":
      return <DarkAngelsSword className={className} />;
    case "blood-angels":
      return <BloodAngelsDrop className={className} />;
    case "thousand-sons":
      return <ThousandSonsStar className={className} />;
  }
}
