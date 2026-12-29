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
  "Demand mastery in every line, every proportion, and every cadence.",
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
  "By the standard of Emperor's Children, complete the task in front of you."
] as const;

const Emblem = createLegionEmblem("spark");

export const emperorsChildrenManifest: FactionSkinManifest = {
  id: "emperors-children",
  category: "chaos",
  frameId: "marble-alabaster",
  patinaMaterial: "marble",
  crestAssetId: "emperors-children",
  ceremonySealId: "wax-seal-chaos",
  label: "Emperor's Children",
  gist: "Chemos Tyrian purple, polished ivory alabaster, and gilded perfection.",
  swatch: "#7c3298",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Warband",
  subFactionDescription: "Choose a Host of Chemos to tune imperial violet, ivory, and gilded brass.",
  defaultSubFaction: "phoenix-guard",
  subFactions: [
    { id: "phoenix-guard", label: "Phoenix Guard", gist: "Royal Tyrian purple, polished gold, and cream ivory.", swatch: "#7e22ce" },
    { id: "kakophoni", label: "Kakophoni", gist: "Deep plum obsidian, magenta resonance, and silver.", swatch: "#a21caf" },
    { id: "flawless-host", label: "Flawless Host", gist: "Pearl alabaster, amethyst trim, and bright gold.", swatch: "#9333ea" },
    { id: "palatine-blades", label: "Palatine Blades", gist: "Velvet violet, champagne brass, and charcoal.", swatch: "#6b21a8" },
  ],
  geometry: {
    radius: "4px",
    bookmarkShape: "spiritstone-ribbon",
    sealShape: "spiritstone-cabochon",
    motionProfile: "elegiac",
  },
  sealClass: "rounded-sm",
  coats: {
    "home": "Chemos",
    "focus": "Aria",
    "boards": "Host",
    "writing-desk": "Libretto",
    "library": "Pavilion",
    "chat": "Chorus",
    "calendar": "Crescendo"
},
  epigraphs: EPIGRAPHS,
  Emblem,
  Bookmark: LegionBookmark,
  MastheadOrnament: LegionMastheadOrnament,
  Divider: LegionDivider,
  Corners: LegionCorners,
  roomIcons: DEFAULT_LEGION_ROOM_ICONS,
};
