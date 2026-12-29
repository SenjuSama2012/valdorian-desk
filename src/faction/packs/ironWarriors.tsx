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
  "Iron within, iron without — outlast every obstacle.",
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
  "By the standard of Iron Warriors, complete the task in front of you."
] as const;

const Emblem = createLegionEmblem("shield");

export const ironWarriorsManifest: FactionSkinManifest = {
  id: "iron-warriors",
  category: "chaos",
  frameId: "obsidian-iron",
  patinaMaterial: "bronze",
  crestAssetId: "iron-warriors",
  ceremonySealId: "wax-seal-chaos",
  label: "Iron Warriors",
  gist: "Medrengard gunmetal iron, hazard ochre, and relentless siege geometry.",
  swatch: "#8a7234",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Grand Company",
  subFactionDescription: "Choose a Grand Company to tune raw steel, weathered iron, and hazard brass.",
  defaultSubFaction: "iron-circle",
  subFactions: [
    { id: "iron-circle", label: "Iron Circle", gist: "Raw gunmetal steel, hazard ochre, and blackened bronze.", swatch: "#a16207" },
    { id: "havoc-battery", label: "Havoc Battery", gist: "Siege concrete, dark iron, and burnished amber.", swatch: "#b45309" },
    { id: "warsmiths", label: "Warsmiths", gist: "Industrial graphite, oxidized brass, and cold steel.", swatch: "#52525b" },
    { id: "siege-breakers", label: "Siege Breakers", gist: "Ash-charred plate, rusted copper, and iron gray.", swatch: "#78350f" },
  ],
  geometry: {
    radius: "0px",
    bookmarkShape: "iron-oath-banner",
    sealShape: "iron-hex-rivet",
    motionProfile: "piston-lock",
  },
  sealClass: "rounded-none",
  coats: {
    "home": "Medrengard",
    "focus": "Attrition",
    "boards": "Trench",
    "writing-desk": "Ballistics",
    "library": "Citadel",
    "chat": "Iron-Vox",
    "calendar": "Siege"
},
  epigraphs: EPIGRAPHS,
  Emblem,
  Bookmark: LegionBookmark,
  MastheadOrnament: LegionMastheadOrnament,
  Divider: LegionDivider,
  Corners: LegionCorners,
  roomIcons: DEFAULT_LEGION_ROOM_ICONS,
};
