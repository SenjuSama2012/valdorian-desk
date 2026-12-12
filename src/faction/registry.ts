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
    | "gauss-conduit"
    | "lancet-ribbon"
    | "hooded-tabard"
    | "cogitator-tape"
    | "iron-oath-banner"
    | "spiritstone-ribbon"
    | "crimson-stole";
  readonly sealShape:
    | "wax-medallion"
    | "hex-engram"
    | "reliquary-shield"
    | "octagonal-oath"
    | "brass-cog"
    | "maltese-iron-seal"
    | "spiritstone-cabochon"
    | "blood-drop-chalice";
  readonly motionProfile:
    | "ceremonial"
    | "phase-snap"
    | "liturgical"
    | "vigilant"
    | "stepper-detent"
    | "crusade-snap"
    | "webway-glide"
    | "elegiac";
};

export type FactionSkinManifest = {
  readonly id: FactionPaintId;
  readonly label: string;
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
  readonly Crest: ComponentType<{ className?: string }>;
  readonly MastheadOrnament: ComponentType<{ side: "left" | "right"; className?: string }>;
  readonly Divider: ComponentType<{ className?: string }>;
  readonly Corners: ComponentType;
  readonly Watermark: ComponentType<{ roomId?: string; className?: string }>;
  readonly roomIcons: Record<CoatSeat, ComponentType<{ className?: string }>>;
};

export const FACTION_SKIN_MANIFESTS: ReadonlyMap<FactionPaintId, FactionSkinManifest> = new Map<
  FactionPaintId,
  FactionSkinManifest
>([
  ["custodes", custodesManifest],
  ["necrons", necronsManifest],
  ["sororitas", sororitasManifest],
  ["dark-angels", darkAngelsManifest],
  ["mechanicus", mechanicusManifest],
  ["black-templars", blackTemplarsManifest],
  ["aeldari", aeldariManifest],
  ["blood-angels", bloodAngelsManifest],
]);

export function getFactionManifest(paint: PaintId): FactionSkinManifest | null {
  switch (paint) {
    case "custodes":
    case "necrons":
    case "sororitas":
    case "dark-angels":
    case "mechanicus":
    case "black-templars":
    case "aeldari":
    case "blood-angels":
      return FACTION_SKIN_MANIFESTS.get(paint) ?? null;
    default:
      return null;
  }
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
