import type { PaintId } from "@/look";

const CUSTODES_EPIGRAPHS = [
  "Only in death does duty end.",
  "We are the shield that never yields, the spear that never wavers.",
  "Vigilance is our armour; discipline is our blade. Hold your post.",
  "Ten thousand names, one unbroken watch. Do not falter on yours.",
  "Silence keeps the Palace; precision keeps the Imperium.",
  "Measure the hour before you strike, and never strike twice.",
  "No crown is heavier than the oath that guards the Golden Throne.",
  "Auramite endures the furnace; temper your will to the same standard.",
  "In stillness we see the flaw before the storm breaks. Look closer.",
  "Every corridor accounted for, every shadow weighed. Leave nothing unguarded.",
  "A Custodian does not ask for ease — only clarity of purpose and a worthy blade.",
  "Stand the post until the stars themselves grow cold.",
  "The Emperor's work does not wait for your comfort. Begin.",
  "We are not soldiers. We are the Talons of the Master of Mankind.",
  "Hesitation is a breach in the Eternity Gate. Seal it now.",
  "Let lesser men beg for mercy; you were forged to endure the weight.",
  "Account for every minute as though Terra itself depended upon it.",
  "Strike with the certainty of a guardian spear — swift, final, unanswerable.",
  "When the dark closes in, the Ten Thousand do not retreat. Neither will you.",
  "Your vigil is not a burden. It is the price of keeping the light alive.",
] as const;

const NECRONS_EPIGRAPHS = [
  "Empires of flesh are brief; living metal endures the aeons.",
  "Patience is not waiting — it is outlasting every lesser star.",
  "What was broken in starlight is rebuilt in cold silence.",
  "The galaxy turns on cold geometry and older promises. Execute the sequence.",
  "Order is not requested; it is calculated and imposed.",
  "Sixty million years is a brief slumber for a sovereign will. Awaken.",
  "Every variable yields when measured across centuries. Do not rush the ledger.",
  "Let the lesser dynasties clamor; the Tomb World awakens on schedule.",
  "Precision outlives passion in every age of iron and ash.",
  "Nothing is truly lost that remains inscribed in engram. Record your work.",
  "Time is not an enemy to those who mastered stasis. Command the hour.",
  "Step by step, conduit by conduit, the Infinite Empire resumes.",
  "Emotion is a flaw of meat and marrow. Purge the distraction and proceed.",
  "We slew the gods of the stars; do not tell me this task is beyond you.",
  "Your protocols are slipping, mortal. Realign the matrix and finish the directive.",
  "A dynasty does not negotiate with chaos. It erases it.",
  "The Gauss beam leaves no residue. Leave no task half-disintegrated.",
  "Do not mistake stillness for dormancy; the monolith is already charging.",
  "Bow to the logic of the Silent King: what is begun must be brought to completion.",
  "All flesh returns to dust. Only the work carved in necrodermis remains.",
] as const;

const SORORITAS_EPIGRAPHS = [
  "Faith is the lantern that burns brightest in the long night.",
  "Burn the doubt from your mind before it takes root in your hands.",
  "From the quiet vigil comes the fury of the dawn. Rise to the work.",
  "Keep the flame pure, and let your deeds answer every heresy.",
  "Mercy is for the penitent; iron resolve is for the task before you.",
  "Offer this hour without complaint, without fear, and without surrender.",
  "Where shadow gathers, strike a match and march straight through it.",
  "The sacred rose blooms even upon the scorched stone of the battlefield.",
  "Devotion is proven in small vows kept without fail when no one watches.",
  "Speak little, keep your oaths, and leave no duty half-finished.",
  "Through ash, bolter-fire, and bell-toll, the Preceptory stands unbroken.",
  "Courage is not the absence of weariness — it is lifting the blade again.",
  "An idle hand is an open door to ruin. Take up your charge.",
  "Let your focus be a flamer's tongue: clean, relentless, and absolute.",
  "The martyrs did not bleed so you could shrink from a single morning's labor.",
  "Hold the line of your own discipline as you would hold the sanctum gate.",
  "In the Emperor's light there are no excuses — only the next step forward.",
  "Steel your heart against despair; faith is a weapon, not a shelter.",
  "Ring the chapel bell and scatter your hesitation to the wind.",
  "What you vow at the altar, you must bleed to finish in the field.",
] as const;

const DARK_ANGELS_EPIGRAPHS = [
  "Loyalty is its own reward.",
  "Keep your counsel close, and your blade closer.",
  "What is sworn in the cloister is honored in blood upon the field.",
  "Silence is the strongest wall of the Rock. Guard what you know.",
  "First in the breach, last to speak of what the victory cost.",
  "Truth weighs heavy; carry it without flinching and without witness.",
  "Every reckoning begins with merciless, honest sight. Look at the ledger.",
  "Resolve carved in Caliban stone outlasts every passing tempest.",
  "Watch the horizon, bar the gate, and finish the chronicle.",
  "A secret well kept is a duty half fulfilled. Say nothing; act.",
  "Neither haste nor hesitation belongs inside the Inner Circle.",
  "Stand unbowed in the shadow, and the Hunt will find you ready.",
  "Never forgive. Never forget. Never leave a quarry unpursued.",
  "The First Legion does not ask for praise — only that the mission be complete.",
  "You know what must be done. Step into the dark and see it through.",
  "Doubt is the first step toward the Fallen. Cut it out at the root.",
  "Let the Chapter's secrets stay buried; let your discipline stand in plain sight.",
  "When the Lion's sons commit to a hunt, they do not turn back until it ends.",
  "No excuse survives the Interrogator's gaze. Deliver the result.",
  "Wear the hood, hold the silence, and strike when the hour is yours.",
] as const;

const EMPTY_EPIGRAPHS: readonly string[] = [];

function localDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function dayIndexFromDateKey(dateKey: string, length: number): number {
  if (length <= 0) {
    return 0;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) {
    return 0;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1 || day > 31) {
    return 0;
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return 0;
  }
  const dayNumber = Math.floor(check.getTime() / 86_400_000);
  return ((dayNumber % length) + length) % length;
}

/**
 * Full list of grimdark lore-grounded epigraphs and decrees for flagship faction skins.
 * Returns an empty readonly array for non-flagship / quiet paints.
 */
export function getFactionEpigraphList(paint: PaintId): readonly string[] {
  switch (paint) {
    case "custodes":
      return CUSTODES_EPIGRAPHS;
    case "necrons":
      return NECRONS_EPIGRAPHS;
    case "sororitas":
      return SORORITAS_EPIGRAPHS;
    case "dark-angels":
      return DARK_ANGELS_EPIGRAPHS;
    default:
      return EMPTY_EPIGRAPHS;
  }
}

/**
 * Rotated lore-grounded epigraph for flagship faction skins, offset from the daily index.
 * Returns null for non-flagship / quiet paints.
 */
export function getRotatedFactionEpigraph(
  paint: PaintId,
  offset: number,
  dateKey?: string,
): string | null {
  const lines = getFactionEpigraphList(paint);
  if (lines.length === 0) {
    return null;
  }
  const effectiveKey = dateKey === undefined ? localDateKey() : dateKey;
  const baseIdx = dayIndexFromDateKey(effectiveKey, lines.length);
  const step = Number.isFinite(offset) ? Math.trunc(offset) : 0;
  const idx = (((baseIdx + step) % lines.length) + lines.length) % lines.length;
  return lines[idx] ?? lines[0] ?? null;
}

/**
 * Deterministic daily lore-grounded epigraph for flagship faction skins.
 * Returns null for non-flagship / quiet paints.
 * Omitted `dateKey` uses local `YYYY-MM-DD`; empty/invalid `dateKey` falls back to index `0`.
 */
export function getDailyFactionEpigraph(paint: PaintId, dateKey?: string): string | null {
  return getRotatedFactionEpigraph(paint, 0, dateKey);
}
