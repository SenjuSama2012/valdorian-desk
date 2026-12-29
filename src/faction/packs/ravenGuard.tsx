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
  "Move quietly, cut precisely, and let results speak.",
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
  "By the standard of Raven Guard, complete the task in front of you."
] as const;

const Emblem = createLegionEmblem("shield");

export const ravenGuardManifest: FactionSkinManifest = {
  id: "raven-guard",
  category: "loyalist-astartes",
  frameId: "obsidian-iron",
  patinaMaterial: "vellum",
  crestAssetId: "raven-guard",
  ceremonySealId: "wax-seal-imperial",
  label: "Raven Guard",
  gist: "Deliverance matte slate, midnight shadow, and razor-silver clarity.",
  swatch: "#475569",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Company",
  subFactionDescription: "Choose a Raven Guard Wing to tune matte slate, shadow obsidian, and silver.",
  defaultSubFaction: "shadow-captains",
  subFactions: [
    { id: "shadow-captains", label: "Shadow Captains", gist: "Matte obsidian, gunmetal silver, and quiet white.", swatch: "#475569" },
    { id: "mor-deythan", label: "Mor Deythan", gist: "Deep midnight slate, cool mist, and steel edge.", swatch: "#334155" },
    { id: "dark-fury", label: "Dark Fury", gist: "Charcoal feather-iron, crimson rim, and silver.", swatch: "#64748b" },
    { id: "raptors", label: "Raptors Recon", gist: "Tactical pine-slate, olive stone, and flat iron.", swatch: "#3f6212" },
  ],
  geometry: {
    radius: "1px",
    bookmarkShape: "bionic-plate",
    sealShape: "iron-hex-rivet",
    motionProfile: "null-stillness",
  },
  sealClass: "rounded-none",
  coats: {
    "home": "Deliverance",
    "focus": "Shroud",
    "boards": "Talon",
    "writing-desk": "Cipher",
    "library": "Ravenspire",
    "chat": "Whisper",
    "calendar": "Eclipse"
},
  epigraphs: EPIGRAPHS,
  Emblem,
  Bookmark: LegionBookmark,
  MastheadOrnament: LegionMastheadOrnament,
  Divider: LegionDivider,
  Corners: LegionCorners,
  roomIcons: DEFAULT_LEGION_ROOM_ICONS,
};
