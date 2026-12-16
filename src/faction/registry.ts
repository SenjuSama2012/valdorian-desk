import type { ComponentType } from "react";
import type { CoatSeat } from "@/coats";
import type { FactionPaintId, PaintId } from "@/look";
import { custodesManifest } from "./packs/custodes";
import { necronsManifest } from "./packs/necrons";
import { sororitasManifest } from "./packs/sororitas";
import { darkAngelsManifest } from "./packs/darkAngels";
import { mechanicusManifest } from "./packs/mechanicus";
import { blackTemplarsManifest } from "./packs/blackTemplars";
import { aeldariManifest } from "./packs/aeldari";
import { bloodAngelsManifest } from "./packs/bloodAngels";
import { sistersOfSilenceManifest } from "./packs/sistersOfSilence";
import { ironHandsManifest } from "./packs/ironHands";
import { drukhariManifest } from "./packs/drukhari";
import { worldEatersManifest } from "./packs/worldEaters";
import { darkMechanicumManifest } from "./packs/darkMechanicum";
import { thousandSonsManifest } from "./packs/thousandSons";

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
  readonly Crest: ComponentType<{ className?: string }>;
  readonly MastheadOrnament: ComponentType<{ side: "left" | "right"; className?: string }>;
  readonly Divider: ComponentType<{ className?: string }>;
  readonly Corners: ComponentType;
  readonly Watermark: ComponentType<{ roomId?: string; className?: string }>;
  readonly roomIcons: Record<CoatSeat, ComponentType<{ className?: string }>>;
};

const FACTION_MANIFEST_RECORD = {
  custodes: custodesManifest,
  "sisters-of-silence": sistersOfSilenceManifest,
  necrons: necronsManifest,
  sororitas: sororitasManifest,
  "dark-angels": darkAngelsManifest,
  "iron-hands": ironHandsManifest,
  aeldari: aeldariManifest,
  drukhari: drukhariManifest,
  "black-templars": blackTemplarsManifest,
  "world-eaters": worldEatersManifest,
  mechanicus: mechanicusManifest,
  "dark-mechanicum": darkMechanicumManifest,
  "blood-angels": bloodAngelsManifest,
  "thousand-sons": thousandSonsManifest,
} as const satisfies Record<FactionPaintId, FactionSkinManifest>;

const FACTION_MANIFEST_LIST: readonly FactionSkinManifest[] = [
  FACTION_MANIFEST_RECORD.custodes,
  FACTION_MANIFEST_RECORD["sisters-of-silence"],
  FACTION_MANIFEST_RECORD.necrons,
  FACTION_MANIFEST_RECORD.sororitas,
  FACTION_MANIFEST_RECORD["dark-angels"],
  FACTION_MANIFEST_RECORD["iron-hands"],
  FACTION_MANIFEST_RECORD.aeldari,
  FACTION_MANIFEST_RECORD.drukhari,
  FACTION_MANIFEST_RECORD["black-templars"],
  FACTION_MANIFEST_RECORD["world-eaters"],
  FACTION_MANIFEST_RECORD.mechanicus,
  FACTION_MANIFEST_RECORD["dark-mechanicum"],
  FACTION_MANIFEST_RECORD["blood-angels"],
  FACTION_MANIFEST_RECORD["thousand-sons"],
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
  necrons: FACTION_MANIFEST_RECORD.necrons.coats,
  sororitas: FACTION_MANIFEST_RECORD.sororitas.coats,
  "dark-angels": FACTION_MANIFEST_RECORD["dark-angels"].coats,
  "iron-hands": FACTION_MANIFEST_RECORD["iron-hands"].coats,
  aeldari: FACTION_MANIFEST_RECORD.aeldari.coats,
  drukhari: FACTION_MANIFEST_RECORD.drukhari.coats,
  "black-templars": FACTION_MANIFEST_RECORD["black-templars"].coats,
  "world-eaters": FACTION_MANIFEST_RECORD["world-eaters"].coats,
  mechanicus: FACTION_MANIFEST_RECORD.mechanicus.coats,
  "dark-mechanicum": FACTION_MANIFEST_RECORD["dark-mechanicum"].coats,
  "blood-angels": FACTION_MANIFEST_RECORD["blood-angels"].coats,
  "thousand-sons": FACTION_MANIFEST_RECORD["thousand-sons"].coats,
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
