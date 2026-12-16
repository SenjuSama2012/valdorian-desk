import { coatFor as registryCoatFor, FACTION_COATS } from "./faction/registry";
import type { FactionPaintId } from "./look";

export const coatSeats = [
  "home",
  "focus",
  "boards",
  "writing-desk",
  "library",
  "chat",
  "calendar",
] as const;

export type CoatSeat = (typeof coatSeats)[number];

export const coats = FACTION_COATS;

export function coatFor(paint: FactionPaintId, seat: CoatSeat): string {
  return registryCoatFor(paint, seat);
}
