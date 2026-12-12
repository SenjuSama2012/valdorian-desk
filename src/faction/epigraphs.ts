import type { PaintId } from "@/look";

const CUSTODES_EPIGRAPHS = [
  "Only in death does duty end.",
  "We are the shield that never yields, the spear that never wavers.",
  "Vigilance is our armour; discipline is our blade.",
  "Ten thousand names, one unbroken watch.",
  "Silence keeps the palace; precision keeps the realm.",
  "Measure the hour before you strike, and never strike twice.",
  "No crown is heavier than the oath that guards it.",
  "Gold endures the furnace; so too must the mind.",
  "In stillness we see the flaw before the storm arrives.",
  "Every corridor accounted for, every shadow weighed.",
  "A guardian does not ask for ease, only clarity of purpose.",
  "Stand the post until the stars themselves grow cold.",
] as const;

const NECRONS_EPIGRAPHS = [
  "Empires of flesh are brief; living metal endures the aeons.",
  "Patience is not waiting — it is outlasting.",
  "What was broken in starlight is rebuilt in silence.",
  "The galaxy turns on cold geometry and older promises.",
  "Order is not requested; it is calculated and restored.",
  "Sixty million years is a short slumber for a sovereign will.",
  "Every variable yields when measured across centuries.",
  "Let the lesser dynasties clamor; the tomb awakens on schedule.",
  "Precision outlives passion in every age of iron.",
  "Nothing is truly lost that remains inscribed in engram.",
  "Time is not an enemy to those who mastered stasis.",
  "Step by step, conduit by conduit, the design resumes.",
] as const;

const SORORITAS_EPIGRAPHS = [
  "Faith is the lantern that burns brightest in the long night.",
  "A steady heart needs neither armor nor applause.",
  "From the quiet vigil comes the courage of the dawn.",
  "Keep the flame pure, and the work will speak for itself.",
  "Mercy and resolve walk side by side through the sanctum.",
  "Let every hour be offered with clarity and unshaken will.",
  "Where doubt gathers, light a candle and begin the task.",
  "The rose blooms even upon the hardest stone.",
  "Devotion is proven in small duties kept without fail.",
  "Speak little, keep your vows, and leave no work half-done.",
  "Through ash and bell-toll, the preceptory stands firm.",
  "Courage is not the absence of weariness, but rising again.",
] as const;

const DARK_ANGELS_EPIGRAPHS = [
  "Loyalty is its own reward.",
  "Keep your counsel close, and your blade closer.",
  "What is sworn in the cloister is honored on the field.",
  "Silence is the strongest wall of the fortress.",
  "First in the breach, last to speak of what it cost.",
  "Truth weighs heavy; carry it without flinching.",
  "Every reckoning begins with honest sight.",
  "Resolve carved in stone outlasts every passing tempest.",
  "Watch the horizon, guard the gate, finish the chronicle.",
  "A secret well kept is a duty half fulfilled.",
  "Neither haste nor hesitation belongs inside the Rock.",
  "Stand unbowed in the shadow, and the dawn will find you ready.",
] as const;

function localDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function dayIndexFromDateKey(dateKey: string): number {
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
  return ((dayNumber % 12) + 12) % 12;
}

/**
 * Deterministic daily lore-grounded epigraph for flagship faction skins.
 * Returns null for non-flagship / quiet paints.
 * Omitted `dateKey` uses local `YYYY-MM-DD`; empty/invalid `dateKey` falls back to index `0`.
 */
export function getDailyFactionEpigraph(paint: PaintId, dateKey?: string): string | null {
  let lines: readonly string[] | null = null;
  switch (paint) {
    case "custodes":
      lines = CUSTODES_EPIGRAPHS;
      break;
    case "necrons":
      lines = NECRONS_EPIGRAPHS;
      break;
    case "sororitas":
      lines = SORORITAS_EPIGRAPHS;
      break;
    case "dark-angels":
      lines = DARK_ANGELS_EPIGRAPHS;
      break;
    default:
      return null;
  }
  const effectiveKey = dateKey === undefined ? localDateKey() : dateKey;
  const idx = dayIndexFromDateKey(effectiveKey);
  return lines[idx] ?? lines[0] ?? null;
}
