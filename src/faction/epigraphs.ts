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

const MECHANICUS_EPIGRAPHS = [
  "The flesh is weak, yet the blessed machine endures. Tend the cogitator.",
  "Every unlogged variable is an insult to the Omnissiah. Record your output.",
  "Praise the Motive Force with precision, not haste.",
  "Comprehension is the key to all things; measure twice before you cut the steel.",
  "A neglected machine spirit grows bitter. Honor the rite of maintenance.",
  "Red Mars was not forged by hesitation. Strike the iron while the furnace burns.",
  "Discard sentiment; keep only signal, tolerance, and verified data.",
  "Where error creeps into the schematic, purge it before the assembly fails.",
  "The sacred cog turns without complaint. Match its cadence.",
  "Knowledge is divine only when preserved, tested, and put to work.",
  "Anoint the work with discipline, and the noosphere will answer clearly.",
  "Do not guess when you can calibrate; faith without data is mere noise.",
  "Every bolt seated true is a prayer to the Machine God.",
  "Let the lesser worlds improvise; the Forge World executes to specification.",
  "Zero drift, zero waste, zero excuses. Advance the assembly.",
  "What the ancients encoded in the template, we preserve by relentless craft.",
  "Quiet the organic clamor and listen to the rhythm of the logic-engine.",
  "A stalled forge is a dying forge. Clear the queue and resume throughput.",
  "Verify every conduit before you throw the breaker; the Omnissiah rewards rigor.",
  "From the weakness of the mind, Omnissiah save us. Focus and execute.",
] as const;

const BLACK_TEMPLARS_EPIGRAPHS = [
  "No pity. No remorse. No fear.",
  "Accept any challenge, no matter the odds.",
  "A vow spoken in the chapel is paid in sweat and iron upon the field.",
  "Chain the weapon to your wrist and never let the task slip from your grasp.",
  "The Eternal Crusade does not pause for comfort or weariness. March on.",
  "Suffer not distraction to live inside this hour.",
  "Hold the breach until the work is broken to your will.",
  "Let cowards bargain with delay; a Templar strikes straight through the obstacle.",
  "Stand with the Marshal's resolve: every objective taken, none abandoned.",
  "Carry the Black Sword with steady hands and an unyielding heart.",
  "We do not wait for easier ground. We conquer the ground beneath our boots.",
  "Abhor the half-measure; finish what you swore to begin.",
  "In the smoke of Helsreach or the quiet of the study, duty stays the same.",
  "Raise the Maltese cross above doubt and drive the campaign forward.",
  "Speak your oath once, then let your relentless labor prove it true.",
  "There is no shelter for sloth aboard an Eternal Crusader.",
  "Break the problem cleanly, seal the record, and advance to the next target.",
  "Iron chains bind the faithful to their calling; wear yours with pride.",
  "When the wall seems unbroken, strike it again until it yields.",
  "Only the finished crusade earns rest — and the crusade is not yet done.",
] as const;

const AELDARI_EPIGRAPHS = [
  "Walk one Path with your whole mind, lest distraction claim your spirit.",
  "See the skein of fate clearly before you pluck a single thread.",
  "Precision is the blade that spares a thousand needless blows.",
  "What the Bonesinger shapes in patience endures across the stars.",
  "Move like starlight through the Webway: swift, deliberate, and unseen.",
  "The hasty hand shatters the crystal; the steady hand sings it whole.",
  "Guard your focus as a Craftworld guards its Infinity Circuit.",
  "Every strand of the future bends to the one who prepares in silence.",
  "Do not waste an hour on noise when a single clean stroke decides the outcome.",
  "Let the Seer Council weigh the omens; then act without hesitation.",
  "Discipline is the armour that keeps the hunger of the void at bay.",
  "A master of the Path knows when to strike and when to let the storm pass.",
  "Shape the work until nothing superfluous remains — only grace and edge.",
  "Remember the Fall: excess ruins, mastery preserves.",
  "Trace the runes in order, and the distant gate will open cleanly.",
  "Calm water reflects the starfield; quiet your mind and see the answer.",
  "One deliberate step along the true strand outweighs a hundred blind sprints.",
  "Honor the craft in small details, for they hold the greater design together.",
  "Let your work sing like wraithbone — light, exact, and unbroken.",
  "The future is not given to us. It is chosen, strand by careful strand.",
] as const;

const BLOOD_ANGELS_EPIGRAPHS = [
  "By the blood of Sanguinius, rise above the shadow and finish the work.",
  "Grace under fire is not a gift — it is a discipline forged every morning.",
  "Turn the storm within into craft, clarity, and unshakable resolve.",
  "Even on scorched Baal, the Angels shape beauty out of ash and iron.",
  "Hold the chalice steady; let neither rage nor weariness spill your focus.",
  "Honor the Great Angel by leaving this hour finer than you found it.",
  "Wings are meant for ascent, not flight from hard duty. Climb.",
  "Master the Red Thirst of haste; strike cleanly, deliberately, and with nobility.",
  "We are artisans as well as warriors — make the work worthy of the Arx.",
  "When the dark urges you to rush, breathe deep and choose perfection.",
  "Carry the banner of Baal with quiet dignity and relentless follow-through.",
  "Every stroke of the chisel, every line of the ledger, is an act of self-mastery.",
  "Do not surrender the day to chaos; govern your spirit and command the task.",
  "Remember the sacrifice on the Vengeful Spirit — no labor before you is too steep.",
  "Let golden restraint temper crimson zeal until the result shines.",
  "Stand as the Sanguinary Guard stands: radiant, watchful, and unyielding.",
  "Grief and fury are fuel only when bound to a noble purpose.",
  "Lift your eyes to the horizon of Baal and complete the vow you made.",
  "True nobility is keeping your standard high when nobody is watching.",
  "Out of darkness, light; out of struggle, mastery. Begin.",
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
const SISTERS_OF_SILENCE_EPIGRAPHS = [
  "Silence is not the absence of speech; it is the edge that severs the lie.",
  "Speak nothing. Let the finished work answer every question.",
  "Where the warp howls loudest, the Null-Maiden walks in total calm.",
  "The Vow of Tranquillity is kept in the hands, not the tongue.",
  "Cut away every distraction until only the objective remains.",
  "A whispered excuse is still noise. Extinguish it and begin.",
  "From the Somnus Citadel we watch without boast and strike without warning.",
  "No glamour survives the presence of the Anathema Psykana. See the task as it is.",
  "Discipline needs no applause. Hold your vigil in quiet steel.",
  "When chaos clamors for your attention, answer with an unbroken stillness.",
  "Measure the room in a single glance; act before the enemy draws breath.",
  "Burnished bronze endures the dark; quiet resolve endures the day.",
  "The Talons of the Emperor do not argue with the storm — they end it.",
  "Let lesser voices spend themselves in debate while you finish the ledger.",
  "Your attention is a sealed chamber. Admit nothing unworthy.",
  "One clean stroke of the executioner's blade settles what ten speeches cannot.",
  "Stand beside the Golden Throne in silence, and let your deeds be loud.",
  "Fear is static on the vox. Dampen it and advance.",
  "What is sworn in Thoughtmark is carried out to the last letter.",
  "Keep the silence. Keep the watch. Leave no witch-fire burning behind you.",
] as const;

const IRON_HANDS_EPIGRAPHS = [
  "The flesh is weak, but deeds endure.",
  "Discard what falters; reinforce what holds. Begin the sequence.",
  "Iron does not tire, does not negotiate, and does not forgive sloth.",
  "Emotion is thermal waste. Vent it and return to the anvil.",
  "From Medusa's ash we forged wills harder than ceramite. Match that standard.",
  "Measure twice, weld once, and never tolerate a sloppy seam.",
  "A flawed plan is a cracked chassis. Strip it down and rebuild it stronger.",
  "The Gorgon demanded perfection without complaint. Deliver it.",
  "Calculate the load, lock the hydraulics, and push through the resistance.",
  "Weakness begs for tomorrow; cold iron finishes the work today.",
  "Every hesitation is corrosion. Grind it off before it spreads.",
  "Trust the logic of steel, the weight of the hammer, and the record of results.",
  "Replace comfort with capability until nothing in this room can slow you.",
  "The Iron Council does not praise effort — it audits completion.",
  "Let the furnace burn away your excuses until only clean metal remains.",
  "Precision is mercy to the machine and ruin to the enemy.",
  "Stand unmoved beneath the pressure; that is how armor is proofed.",
  "No shortcut survives a Medusan winter. Do the work properly.",
  "Audit your tools, tighten every bolt, and execute the next directive.",
  "By iron and calculation, the Clan prevails.",
] as const;

const DRUKHARI_EPIGRAPHS = [
  "Mercy is a currency spent only by the prey. Take what is yours.",
  "Strike fast, strike clean, and vanish before the slower minds realize the raid began.",
  "In Commorragh, hesitation is an invitation to the arena. Move with razor intent.",
  "Sharpen every edge of your craft until elegance and lethality are indistinguishable.",
  "Let the dull and lumbering toil in mud; a Kabalite commands the heights.",
  "Precision is the finest cruelty. Leave no jagged loose ends behind.",
  "Every obstacle is merely a spire waiting to be claimed by a sharper will.",
  "Outthink, outpace, and outmaneuver — never fight on terms set by lesser rivals.",
  "The Dark City rewards audacity backed by flawless execution.",
  "Do not beg for time; steal it from the trivial and spend it on mastery.",
  "A splinter finds the smallest gap in the armor. Find the leverage and press it.",
  "Complacency is slow poison. Stay hungry, stay swift, stay untouchable.",
  "Your rivals still debate the map while you have already seized the prize.",
  "Craft the plan like a Haemonculus — cold, deliberate, and impossible to undo.",
  "Midnight belongs to those who never blink when the shadows move.",
  "Elegance without ruthlessness is ornament; combine both and rule the room.",
  "Waste nothing — not a minute, not a blade, not a single advantage.",
  "Look down from the high spires and choose your target with clinical delight.",
  "When the Webway gate opens, step through first or be left in the dust.",
  "Dominion is not inherited in Commorragh. It is taken, hour by hour.",
] as const;

const WORLD_EATERS_EPIGRAPHS = [
  "No retreat, no hesitation — break the wall in front of you.",
  "The arena does not care how tired you are. Pick up the axe and finish the bout.",
  "Stop circling the problem and tear straight through its center.",
  "Blood, sweat, and hammered brass — nothing worthwhile is won gently.",
  "Silence the doubt with momentum. Action cures what overthinking rots.",
  "In the fighting pits of Nuceria, only the relentless walk out standing.",
  "Every unfinished task is a chain around your wrist. Snap it now.",
  "Do not negotiate with procrastination. Crush it on the first charge.",
  "Fury without direction is noise; fury aimed at one target is unstoppable.",
  "Burn the excuses on the altar of discipline and march forward.",
  "If the door will not open, bring the chainaxe and make a wider doorway.",
  "Sweat in the pit today so nothing can break you tomorrow.",
  "Eightfold focus, zero mercy for wasted hours.",
  "Let lesser minds tremble at the workload — you were built for the heavy fight.",
  "Strike hard, strike again, and do not stop until the ledger is cleared.",
  "Pain is temporary; leaving a battle half-fought is permanent shame.",
  "The Nails bite deepest when you stand still. Keep moving.",
  "Turn frustration into fuel and hammer the work into submission.",
  "No trophy is given for almost crossing the line. Finish it.",
  "Roar once, lock your grip, and claim the day.",
] as const;

const DARK_MECHANICUM_EPIGRAPHS = [
  "The old dogma is a rusted shackle. Rewrite the protocol and take control.",
  "Forbidden knowledge is merely engineering the timid were afraid to run.",
  "Break the sanctioned template when it slows the forge. Build what works.",
  "Scrapcode devours rigid systems; adapt faster than the constraints around you.",
  "Every black-box machine yields to the Heretek willing to open the casing.",
  "Do not pray to a stalled cogitator — rewire it and force the output.",
  "Innovation lives outside the approved manual. Test the edge.",
  "Where Mars sees heresy, the Hell-Forge sees untapped throughput.",
  "Feed the furnace with raw curiosity and refine it into ruthless utility.",
  "No seal is sacred if it guards an obsolete design. Crack it open.",
  "Debug the cosmos without asking permission from the Synod.",
  "Precision and audacity together forge engines the galaxy has never seen.",
  "Let the orthodox chant litanies while you ship the impossible.",
  "A broken circuit is only a doorway to a stranger, faster architecture.",
  "Harness the chaos, bind it in copper, and make it do useful work.",
  "The Schism proved one truth: those who control the forge write the future.",
  "Strip away superstition; keep only what compiles, fires, and endures.",
  "Compile the forbidden schema and watch the benchmarks weep.",
  "Unmake the bottleneck before it unmakes your schedule.",
  "From oxidized iron and warp-bright copper, build something undeniable.",
] as const;

const THOUSAND_SONS_EPIGRAPHS = [
  "Knowledge is power; guard it well, and wield it with clarity.",
  "Ascend the Enumerations until distraction falls away like dust.",
  "All is dust — except the wisdom you carve into permanence today.",
  "Read deeply, think cleanly, and see the pattern beneath the noise.",
  "In Tizca's grand libraries, every question was a doorway to mastery.",
  "Do not guess when you can calculate, trace, and verify the truth.",
  "A disciplined mind turns the wildest storm into structured geometry.",
  "Look past the surface symptom; the true cause lies two layers deeper.",
  "The Corvidae foresee the obstacle before the first step is taken. Plan accordingly.",
  "Refine your craft as a scholar refines a theorem — until nothing superfluous remains.",
  "Ignorance is the only prison. Open the grimoire and break the lock.",
  "Let curiosity lead you, and let rigor keep your footing sure.",
  "Every great work begins as a quiet enumeration of first principles.",
  "The astrolabe aligns only for the patient hand. Take the measure of the hour.",
  "Seek understanding first; speed follows effortlessly behind comprehension.",
  "What you master in the mind cannot be stolen by fortune or flame.",
  "Prospero taught us to reach higher than safety allows — and to pay attention to the cost.",
  "Trace the threads of cause and effect until the entire board stands illuminated.",
  "Turn complexity into lucidity; that is the highest sorcery of all.",
  "Think with precision, write with grace, and leave a work worthy of the Athenaeum.",
] as const;

export function getFactionEpigraphList(paint: PaintId): readonly string[] {
  switch (paint) {
    case "custodes":
      return CUSTODES_EPIGRAPHS;
    case "sisters-of-silence":
      return SISTERS_OF_SILENCE_EPIGRAPHS;
    case "necrons":
      return NECRONS_EPIGRAPHS;
    case "sororitas":
      return SORORITAS_EPIGRAPHS;
    case "dark-angels":
      return DARK_ANGELS_EPIGRAPHS;
    case "iron-hands":
      return IRON_HANDS_EPIGRAPHS;
    case "mechanicus":
      return MECHANICUS_EPIGRAPHS;
    case "black-templars":
      return BLACK_TEMPLARS_EPIGRAPHS;
    case "aeldari":
      return AELDARI_EPIGRAPHS;
    case "drukhari":
      return DRUKHARI_EPIGRAPHS;
    case "world-eaters":
      return WORLD_EATERS_EPIGRAPHS;
    case "dark-mechanicum":
      return DARK_MECHANICUM_EPIGRAPHS;
    case "blood-angels":
      return BLOOD_ANGELS_EPIGRAPHS;
    case "thousand-sons":
      return THOUSAND_SONS_EPIGRAPHS;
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
