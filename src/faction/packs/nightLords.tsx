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
  "Strike under midnight clarity and leave no doubt behind.",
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
  "By the standard of Night Lords, complete the task in front of you."
] as const;

const Emblem = createLegionEmblem("spark");

export const nightLordsManifest: FactionSkinManifest = {
  id: "night-lords",
  category: "chaos",
  frameId: "obsidian-iron",
  patinaMaterial: "vellum",
  crestAssetId: "night-lords",
  ceremonySealId: "wax-seal-chaos",
  label: "Night Lords",
  gist: "Nostramo midnight blue, storm-bolt cyan, and crimson lightning trim.",
  swatch: "#243f88",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Warband",
  subFactionDescription: "Choose a Nostraman Claw to tune midnight navy, storm silver, and crimson.",
  defaultSubFaction: "atramentar",
  subFactions: [
    { id: "atramentar", label: "Atramentar", gist: "Deep Nostramo midnight, storm lightning, and crimson.", swatch: "#1e3a8a" },
    { id: "raptor-cult", label: "Raptor Cult", gist: "Indigo slate, electric cyan arc, and dark bronze.", swatch: "#1d4ed8" },
    { id: "first-claw", label: "First Claw", gist: "Weathered night-blue, pale bone, and scarlet edge.", swatch: "#991b1b" },
    { id: "kyroptera", label: "Kyroptera", gist: "Abyssal navy, burnished brass, and steel blue.", swatch: "#312e81" },
  ],
  geometry: {
    radius: "1px",
    bookmarkShape: "splinter-blade",
    sealShape: "obsidian-shard",
    motionProfile: "razor-dart",
  },
  sealClass: "rounded-none",
  coats: {
    "home": "Nostramo",
    "focus": "Stalk",
    "boards": "Claw",
    "writing-desk": "Indictment",
    "library": "Flaying-Pit",
    "chat": "Vox-Static",
    "calendar": "Midnight-Clad"
},
  epigraphs: EPIGRAPHS,
  Emblem,
  Bookmark: LegionBookmark,
  MastheadOrnament: LegionMastheadOrnament,
  Divider: LegionDivider,
  Corners: LegionCorners,
  roomIcons: DEFAULT_LEGION_ROOM_ICONS,
};
