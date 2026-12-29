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
  "Every visible plan conceals a quieter, cleaner path.",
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
  "By the standard of Alpha Legion, complete the task in front of you."
] as const;

const Emblem = createLegionEmblem("spark");

export const alphaLegionManifest: FactionSkinManifest = {
  id: "alpha-legion",
  category: "chaos",
  frameId: "wraithbone-spire",
  patinaMaterial: "marble",
  crestAssetId: "alpha-legion",
  ceremonySealId: "wax-seal-chaos",
  label: "Alpha Legion",
  gist: "Hydra deep teal-cyan, frosted silver, and understated precision.",
  swatch: "#227874",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Cell",
  subFactionDescription: "Choose an Operative Cell to tune deep teal, sea-slate, and silver trim.",
  defaultSubFaction: "lernaean",
  subFactions: [
    { id: "lernaean", label: "Lernaean", gist: "Deep hydra teal, brushed silver, and dark slate.", swatch: "#0f766e" },
    { id: "headhunters", label: "Headhunters", gist: "Midnight ocean, cold cyan glint, and stealth iron.", swatch: "#0e7490" },
    { id: "effrit", label: "Effrit Stealth", gist: "Smoke-teal obsidian, pale steel, and quiet ink.", swatch: "#115e59" },
    { id: "ghost-legion", label: "Ghost Legion", gist: "Misted verdigris, gunmetal, and silver thread.", swatch: "#334155" },
  ],
  geometry: {
    radius: "2px",
    bookmarkShape: "splinter-blade",
    sealShape: "hex-engram",
    motionProfile: "astral-drift",
  },
  sealClass: "rounded-sm",
  coats: {
    "home": "Hydra",
    "focus": "Cell",
    "boards": "Operation",
    "writing-desk": "Dossier",
    "library": "Dead-Drop",
    "chat": "Ghost-Channel",
    "calendar": "Harrowing"
},
  epigraphs: EPIGRAPHS,
  Emblem,
  Bookmark: LegionBookmark,
  MastheadOrnament: LegionMastheadOrnament,
  Divider: LegionDivider,
  Corners: LegionCorners,
  roomIcons: DEFAULT_LEGION_ROOM_ICONS,
};
