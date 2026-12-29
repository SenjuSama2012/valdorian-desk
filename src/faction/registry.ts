import type { ComponentType } from "react";
import type { CoatSeat } from "@/coats";
import type { PatinaMaterial } from "@/components/CoatPatinaOverlay";
import type { FactionPaintId, PaintId } from "@/look";
import { custodesManifest } from "./packs/custodes";
import { sistersOfSilenceManifest } from "./packs/sistersOfSilence";
import { sororitasManifest } from "./packs/sororitas";
import { mechanicusManifest } from "./packs/mechanicus";
import { darkAngelsManifest } from "./packs/darkAngels";
import { whiteScarsManifest } from "./packs/whiteScars";
import { spaceWolvesManifest } from "./packs/spaceWolves";
import { imperialFistsManifest } from "./packs/imperialFists";
import { bloodAngelsManifest } from "./packs/bloodAngels";
import { ironHandsManifest } from "./packs/ironHands";
import { ultramarinesManifest } from "./packs/ultramarines";
import { salamandersManifest } from "./packs/salamanders";
import { ravenGuardManifest } from "./packs/ravenGuard";
import { blackTemplarsManifest } from "./packs/blackTemplars";
import { emperorsChildrenManifest } from "./packs/emperorsChildren";
import { ironWarriorsManifest } from "./packs/ironWarriors";
import { nightLordsManifest } from "./packs/nightLords";
import { worldEatersManifest } from "./packs/worldEaters";
import { deathGuardManifest } from "./packs/deathGuard";
import { thousandSonsManifest } from "./packs/thousandSons";
import { blackLegionManifest } from "./packs/blackLegion";
import { wordBearersManifest } from "./packs/wordBearers";
import { alphaLegionManifest } from "./packs/alphaLegion";
import { darkMechanicumManifest } from "./packs/darkMechanicum";
import { necronsManifest } from "./packs/necrons";
import { aeldariManifest } from "./packs/aeldari";
import { drukhariManifest } from "./packs/drukhari";

export type FactionCategory = "imperium" | "loyalist-astartes" | "chaos" | "xenos";
export type CeremonySealId = "wax-seal-imperial" | "wax-seal-chaos" | "compass-medallion";

export type FactionSubFaction = {
  readonly id: string;
  readonly label: string;
  readonly gist: string;
  readonly swatch: string;
};

export type FactionGeometryProfile = {
  readonly radius: string;
  readonly bookmarkShape:
    | "forked-pennant"
    | "null-pennant"
    | "gauss-conduit"
    | "lancet-ribbon"
    | "hooded-tabard"
    | "cogitator-tape"
    | "iron-oath-banner"
    | "spiritstone-ribbon"
    | "crimson-stole"
    | "bionic-plate"
    | "splinter-blade"
    | "chain-tassel"
    | "scrapcode-ribbon"
    | "scarab-cartouche";
  readonly sealShape:
    | "wax-medallion"
    | "silent-brooch"
    | "hex-engram"
    | "reliquary-shield"
    | "octagonal-oath"
    | "brass-cog"
    | "maltese-iron-seal"
    | "spiritstone-cabochon"
    | "blood-drop-chalice"
    | "iron-hex-rivet"
    | "obsidian-shard"
    | "brass-fang"
    | "fractured-cog"
    | "prospero-sigil";
  readonly motionProfile:
    | "ceremonial"
    | "null-stillness"
    | "phase-snap"
    | "liturgical"
    | "vigilant"
    | "stepper-detent"
    | "crusade-snap"
    | "webway-glide"
    | "elegiac"
    | "piston-lock"
    | "razor-dart"
    | "chain-strike"
    | "warp-jitter"
    | "astral-drift";
};

export type FactionSkinManifest = {
  readonly id: FactionPaintId;
  readonly category: FactionCategory;
  readonly frameId: string;
  readonly patinaMaterial: PatinaMaterial;
  readonly crestAssetId: string;
  readonly ceremonySealId: CeremonySealId;
  readonly label: string;
  readonly gist: string;
  readonly swatch: string;
  readonly flagship: boolean;
  readonly fullSkin: boolean;
  readonly subFactionTitle: string;
  readonly subFactionDescription: string;
  readonly defaultSubFaction: string;
  readonly subFactions: readonly [
    FactionSubFaction,
    FactionSubFaction,
    FactionSubFaction,
    FactionSubFaction,
  ];
  readonly geometry: FactionGeometryProfile;
  readonly sealClass: string;
  readonly coats: Readonly<Record<CoatSeat, string>>;
  readonly epigraphs: readonly string[];
  readonly Emblem: ComponentType<{ className?: string }>;
  readonly Bookmark: ComponentType;
  readonly Crest?: ComponentType<{ className?: string }>;
  readonly MastheadOrnament: ComponentType<{ side: "left" | "right"; className?: string }>;
  readonly Divider: ComponentType<{ className?: string }>;
  readonly Corners: ComponentType;
  readonly Watermark?: ComponentType<{ roomId?: string; className?: string }>;
  readonly roomIcons: Record<CoatSeat, ComponentType<{ className?: string }>>;
};

const FACTION_MANIFEST_RECORD = {
  custodes: custodesManifest,
  "sisters-of-silence": sistersOfSilenceManifest,
  sororitas: sororitasManifest,
  mechanicus: mechanicusManifest,
  "dark-angels": darkAngelsManifest,
  "white-scars": whiteScarsManifest,
  "space-wolves": spaceWolvesManifest,
  "imperial-fists": imperialFistsManifest,
  "blood-angels": bloodAngelsManifest,
  "iron-hands": ironHandsManifest,
  ultramarines: ultramarinesManifest,
  salamanders: salamandersManifest,
  "raven-guard": ravenGuardManifest,
  "black-templars": blackTemplarsManifest,
  "emperors-children": emperorsChildrenManifest,
  "iron-warriors": ironWarriorsManifest,
  "night-lords": nightLordsManifest,
  "world-eaters": worldEatersManifest,
  "death-guard": deathGuardManifest,
  "thousand-sons": thousandSonsManifest,
  "black-legion": blackLegionManifest,
  "word-bearers": wordBearersManifest,
  "alpha-legion": alphaLegionManifest,
  "dark-mechanicum": darkMechanicumManifest,
  necrons: necronsManifest,
  aeldari: aeldariManifest,
  drukhari: drukhariManifest,
} as const satisfies Record<FactionPaintId, FactionSkinManifest>;

const FACTION_MANIFEST_LIST: readonly FactionSkinManifest[] = [
  FACTION_MANIFEST_RECORD.custodes,
  FACTION_MANIFEST_RECORD["sisters-of-silence"],
  FACTION_MANIFEST_RECORD.sororitas,
  FACTION_MANIFEST_RECORD.mechanicus,
  FACTION_MANIFEST_RECORD["dark-angels"],
  FACTION_MANIFEST_RECORD["white-scars"],
  FACTION_MANIFEST_RECORD["space-wolves"],
  FACTION_MANIFEST_RECORD["imperial-fists"],
  FACTION_MANIFEST_RECORD["blood-angels"],
  FACTION_MANIFEST_RECORD["iron-hands"],
  FACTION_MANIFEST_RECORD.ultramarines,
  FACTION_MANIFEST_RECORD.salamanders,
  FACTION_MANIFEST_RECORD["raven-guard"],
  FACTION_MANIFEST_RECORD["black-templars"],
  FACTION_MANIFEST_RECORD["emperors-children"],
  FACTION_MANIFEST_RECORD["iron-warriors"],
  FACTION_MANIFEST_RECORD["night-lords"],
  FACTION_MANIFEST_RECORD["world-eaters"],
  FACTION_MANIFEST_RECORD["death-guard"],
  FACTION_MANIFEST_RECORD["thousand-sons"],
  FACTION_MANIFEST_RECORD["black-legion"],
  FACTION_MANIFEST_RECORD["word-bearers"],
  FACTION_MANIFEST_RECORD["alpha-legion"],
  FACTION_MANIFEST_RECORD["dark-mechanicum"],
  FACTION_MANIFEST_RECORD.necrons,
  FACTION_MANIFEST_RECORD.aeldari,
  FACTION_MANIFEST_RECORD.drukhari,
];

export const FACTION_SKIN_MANIFESTS: ReadonlyMap<FactionPaintId, FactionSkinManifest> = new Map<
  FactionPaintId,
  FactionSkinManifest
>(FACTION_MANIFEST_LIST.map((manifest) => [manifest.id, manifest]));

const MANIFESTS_BY_PAINT: ReadonlyMap<PaintId, FactionSkinManifest> = new Map<
  PaintId,
  FactionSkinManifest
>(FACTION_MANIFEST_LIST.map((manifest) => [manifest.id, manifest]));

export const FACTION_COATS = {
  custodes: FACTION_MANIFEST_RECORD.custodes.coats,
  "sisters-of-silence": FACTION_MANIFEST_RECORD["sisters-of-silence"].coats,
  sororitas: FACTION_MANIFEST_RECORD.sororitas.coats,
  mechanicus: FACTION_MANIFEST_RECORD.mechanicus.coats,
  "dark-angels": FACTION_MANIFEST_RECORD["dark-angels"].coats,
  "white-scars": FACTION_MANIFEST_RECORD["white-scars"].coats,
  "space-wolves": FACTION_MANIFEST_RECORD["space-wolves"].coats,
  "imperial-fists": FACTION_MANIFEST_RECORD["imperial-fists"].coats,
  "blood-angels": FACTION_MANIFEST_RECORD["blood-angels"].coats,
  "iron-hands": FACTION_MANIFEST_RECORD["iron-hands"].coats,
  ultramarines: FACTION_MANIFEST_RECORD.ultramarines.coats,
  salamanders: FACTION_MANIFEST_RECORD.salamanders.coats,
  "raven-guard": FACTION_MANIFEST_RECORD["raven-guard"].coats,
  "black-templars": FACTION_MANIFEST_RECORD["black-templars"].coats,
  "emperors-children": FACTION_MANIFEST_RECORD["emperors-children"].coats,
  "iron-warriors": FACTION_MANIFEST_RECORD["iron-warriors"].coats,
  "night-lords": FACTION_MANIFEST_RECORD["night-lords"].coats,
  "world-eaters": FACTION_MANIFEST_RECORD["world-eaters"].coats,
  "death-guard": FACTION_MANIFEST_RECORD["death-guard"].coats,
  "thousand-sons": FACTION_MANIFEST_RECORD["thousand-sons"].coats,
  "black-legion": FACTION_MANIFEST_RECORD["black-legion"].coats,
  "word-bearers": FACTION_MANIFEST_RECORD["word-bearers"].coats,
  "alpha-legion": FACTION_MANIFEST_RECORD["alpha-legion"].coats,
  "dark-mechanicum": FACTION_MANIFEST_RECORD["dark-mechanicum"].coats,
  necrons: FACTION_MANIFEST_RECORD.necrons.coats,
  aeldari: FACTION_MANIFEST_RECORD.aeldari.coats,
  drukhari: FACTION_MANIFEST_RECORD.drukhari.coats,
} as const satisfies Record<FactionPaintId, Readonly<Record<CoatSeat, string>>>;

export function listFactionManifests(): readonly FactionSkinManifest[] {
  return FACTION_MANIFEST_LIST;
}

export function getFactionManifest(paint: PaintId): FactionSkinManifest | null {
  return MANIFESTS_BY_PAINT.get(paint) ?? null;
}

export function coatFor(paint: FactionPaintId, seat: CoatSeat): string {
  return FACTION_MANIFEST_RECORD[paint].coats[seat];
}

export function hasFactionSkin(paint: PaintId): boolean {
  return getFactionManifest(paint) !== null;
}

export function resolveSubFaction(paint: PaintId, saved?: string | null): string | null {
  const manifest = getFactionManifest(paint);
  if (!manifest) {
    return null;
  }
  if (typeof saved === "string" && manifest.subFactions.some((sf) => sf.id === saved)) {
    return saved;
  }
  return manifest.defaultSubFaction;
}
