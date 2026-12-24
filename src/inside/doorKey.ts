// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-065, A-64: the one rule of the key E, which opens doors and also works the errands (REQ-050):
 * at a door that the player can open, and only there, E means the door. Everywhere else it means
 * the errand. Help, the README and the hints say the same. Touch screens have a button for each.
 */

/** The rule in words for the player (src/ui/controls.ts). */
export const DOOR_RULE =
  "at a house door you face: go in, or out again; there E is only the door, so step away from it for an errand";

/** The key help of the footer in a house. */
export const INSIDE_CONTROLS =
  "WASD walk · Shift run · drag to look · E at the door go out · M map · U sound · H help";

/** What E does now. */
export function useKey(atDoor: boolean): "door" | "errand" {
  return atDoor ? "door" : "errand";
}

/** What the hint box says. */
export interface DoorHint {
  /** The door that E opens now. */
  readonly door: "in" | "out" | undefined;
  /** A second meaning of E that has to wait: an offered errand, or one that asks for a second press. */
  readonly errand: boolean;
  readonly touch: boolean;
}

export function doorHint({ door, errand, touch }: DoorHint): string {
  if (!door) return "";
  const text = `${touch ? "Tap Door" : "Press E"} to go ${door}`;
  // On a touch screen the errand has a button of its own.
  return errand && !touch ? `${text} · step away from the door for the errand` : text;
}

/** The answer to a key that has no use in a house: the car, the airplane, the picnic and so on. */
export const NOT_INSIDE = "Not in the house: go out first";
