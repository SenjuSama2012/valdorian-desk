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
  "Endure steadily; consistency outlives every storm.",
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
  "By the standard of Death Guard, complete the task in front of you."
] as const;

const Emblem = createLegionEmblem("shield");

export const deathGuardManifest: FactionSkinManifest = {
  id: "death-guard",
  category: "chaos",
  frameId: "obsidian-iron",
  patinaMaterial: "bronze",
  crestAssetId: "death-guard",
  ceremonySealId: "wax-seal-chaos",
  label: "Death Guard",
  gist: "Barbarus verdigris moss, pale bone-sage, and weathered bronze iron.",
  swatch: "#5d6e3c",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Plague Company",
  subFactionDescription: "Choose a Vectorium of Barbarus to tune muted olive, bone, and tarnished brass.",
  defaultSubFaction: "harbingers",
  subFactions: [
    { id: "harbingers", label: "Harbingers", gist: "Weathered olive-moss, tarnished brass, and pale bone.", swatch: "#4d7c0f" },
    { id: "inexorable", label: "The Inexorable", gist: "Iron-moss slate, corroded copper, and lichen gray.", swatch: "#57534e" },
    { id: "ferrymen", label: "The Ferrymen", gist: "Muted sage-black, oxidized verdigris, and dark bronze.", swatch: "#3f6212" },
    { id: "wretched", label: "The Wretched", gist: "Dusty parchment, dark bile-bronze, and soot.", swatch: "#713f12" },
  ],
  geometry: {
    radius: "2px",
    bookmarkShape: "cogitator-tape",
    sealShape: "brass-cog",
    motionProfile: "ceremonial",
  },
  sealClass: "rounded-sm",
  coats: {
    "home": "Barbarus",
    "focus": "Endurance",
    "boards": "Vectorium",
    "writing-desk": "Tally",
    "library": "Plague-Vault",
    "chat": "Drone",
    "calendar": "Blight"
},
  epigraphs: EPIGRAPHS,
  Emblem,
  Bookmark: LegionBookmark,
  MastheadOrnament: LegionMastheadOrnament,
  Divider: LegionDivider,
  Corners: LegionCorners,
  roomIcons: DEFAULT_LEGION_ROOM_ICONS,
};
