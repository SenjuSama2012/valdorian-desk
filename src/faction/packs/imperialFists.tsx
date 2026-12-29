import type { FactionSkinManifest } from "../registry";
import {
  createLegionEmblem,
  DEFAULT_LEGION_ROOM_ICONS,
  LegionBookmark,
  LegionCorners,
  LegionDivider,
  LegionMastheadOrnament,
} from "./legionChrome";

const EPIGRAPHS = [
  "Hold the wall, verify every joint, and fortify the foundation.",
  "Discipline turns intention into finished work.",
  "Name the objective plainly, then begin without hesitation.",
  "Small daily victories forge enduring mastery.",
  "Cut distraction before it cuts into your craft.",
  "Every clean page begins with one honest sentence.",
  "Guard your focus as a strategist guards the high ground.",
  "Finish what is open before opening another front.",
  "Precision outlives speed when the standard is high.",
  "Record what you learn so tomorrow starts further ahead.",
  "A clear desk invites clear thinking.",
  "Review the ledger; discard what no longer serves the mission.",
  "Consistency beats brilliance every single week.",
  "Build systems that hold firm under pressure.",
  "Respect the craft enough to refine the second draft.",
  "Measure progress by shipped artifacts, not hours spent.",
  "Let calm structure replace anxious urgency.",
  "Test assumptions early and adjust without pride.",
  "Protect the deep-work hour at all costs.",
  "By the standard of Imperial Fists, complete the task in front of you."
] as const;

const Emblem = createLegionEmblem("shield");

export const imperialFistsManifest: FactionSkinManifest = {
  id: "imperial-fists",
  category: "loyalist-astartes",
  frameId: "auramite-filigree",
  patinaMaterial: "bronze",
  crestAssetId: "imperial-fists",
  ceremonySealId: "wax-seal-imperial",
  label: "Imperial Fists",
  gist: "Phalanx bastion-ochre, forged gunmetal, and unyielding masonry precision.",
  swatch: "#c9961e",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Company",
  subFactionDescription: "Choose a Phalanx Company to tune bastion gold, stone, and crimson heraldry.",
  defaultSubFaction: "phalanx-warders",
  subFactions: [
    { id: "phalanx-warders", label: "Phalanx Warders", gist: "Burnished bastion-ochre, iron-black trim, and crimson shield.", swatch: "#a16207" },
    { id: "huscarls", label: "Huscarls", gist: "Deep obsidian stone, sovereign gold, and alabaster.", swatch: "#854d0e" },
    { id: "templar-brethren", label: "Templar Brethren", gist: "Tempered slate, bright brass, and oath-parchment.", swatch: "#334155" },
    { id: "siege-masters", label: "Siege Masters", gist: "Reinforced concrete, hazard amber, and forged steel.", swatch: "#b45309" },
  ],
  geometry: {
    radius: "0px",
    bookmarkShape: "iron-oath-banner",
    sealShape: "octagonal-oath",
    motionProfile: "piston-lock",
  },
  sealClass: "rounded-none",
  coats: {
    "home": "Phalanx",
    "focus": "Bastion",
    "boards": "Rampart",
    "writing-desk": "Blueprint",
    "library": "Siege-Vault",
    "chat": "Vox-Wall",
    "calendar": "Bulwark"
},
  epigraphs: EPIGRAPHS,
  Emblem,
  Bookmark: LegionBookmark,
  MastheadOrnament: LegionMastheadOrnament,
  Divider: LegionDivider,
  Corners: LegionCorners,
  roomIcons: DEFAULT_LEGION_ROOM_ICONS,
};
