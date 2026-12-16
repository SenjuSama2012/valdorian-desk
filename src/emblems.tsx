import { getFactionManifest } from "./faction/registry";
import type { PaintId } from "./look";

export { AeldariRune } from "./faction/packs/aeldari";
export { TemplarCross } from "./faction/packs/blackTemplars";
export { BloodAngelsDrop } from "./faction/packs/bloodAngels";
export { Eagle } from "./faction/packs/custodes";
export { DarkAngelsSword } from "./faction/packs/darkAngels";
export { DarkMechanicumCog } from "./faction/packs/darkMechanicum";
export { DrukhariBlade } from "./faction/packs/drukhari";
export { IronGauntlet } from "./faction/packs/ironHands";
export { MechanicusCog } from "./faction/packs/mechanicus";
export { NecronAnkh } from "./faction/packs/necrons";
export { SistersOfSilenceBlade } from "./faction/packs/sistersOfSilence";
export { SororitasFleur } from "./faction/packs/sororitas";
export { ThousandSonsStar } from "./faction/packs/thousandSons";
export { WorldEatersEmblem as WorldEatersCrest } from "./faction/packs/worldEaters";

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
  const manifest = getFactionManifest(paint);
  if (!manifest) {
    return null;
  }
  const Emblem = manifest.Emblem;
  return <Emblem className={className} />;
}
