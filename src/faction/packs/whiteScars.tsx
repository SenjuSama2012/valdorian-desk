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
  "Ride with the wind, strike with the storm, and leave no work unfinished.",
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
  "By the standard of White Scars, complete the task in front of you."
] as const;

const Emblem = createLegionEmblem("shield");

export const whiteScarsManifest: FactionSkinManifest = {
  id: "white-scars",
  category: "loyalist-astartes",
  frameId: "auramite-filigree",
  patinaMaterial: "vellum",
  crestAssetId: "white-scars",
  ceremonySealId: "wax-seal-imperial",
  label: "White Scars",
  gist: "Chogoris storm-ivory, crimson lightning, and swift steppe discipline.",
  swatch: "#b83028",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Brotherhood",
  subFactionDescription: "Choose a Chogorian Brotherhood to tune storm-ivory, crimson, and lacquer accents.",
  defaultSubFaction: "tulwar",
  subFactions: [
    { id: "tulwar", label: "Brotherhood of the Tulwar", gist: "Steppe ivory, crimson lacquer, and storm-silver speed.", swatch: "#b83028" },
    { id: "stormseer", label: "Stormseer Conclave", gist: "Cloud-slate, cobalt lightning, and white silk.", swatch: "#2563eb" },
    { id: "ebon-keshig", label: "Ebon Keshig", gist: "Volcanic basalt, warm ivory trim, and ember-red oath.", swatch: "#991b1b" },
    { id: "sagyar-mazan", label: "Sagyar Mazan", gist: "Ashen stone, bronze storm-sigils, and pale vellum.", swatch: "#92400e" },
  ],
  geometry: {
    radius: "2px",
    bookmarkShape: "forked-pennant",
    sealShape: "wax-medallion",
    motionProfile: "webway-glide",
  },
  sealClass: "rounded-sm",
  coats: {
    "home": "Chogoris",
    "focus": "Tempest",
    "boards": "Ordu",
    "writing-desk": "Calligraphy",
    "library": "Khanate",
    "chat": "Wind",
    "calendar": "Hunt"
},
  epigraphs: EPIGRAPHS,
  Emblem,
  Bookmark: LegionBookmark,
  MastheadOrnament: LegionMastheadOrnament,
  Divider: LegionDivider,
  Corners: LegionCorners,
  roomIcons: DEFAULT_LEGION_ROOM_ICONS,
};
