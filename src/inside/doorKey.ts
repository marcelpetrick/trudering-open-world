// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-065, REQ-070, A-64: the one rule of the key E, which opens doors, throws peanuts to the crows
 * and works the errands (REQ-050). At a door that the player can open, E means the door. On the
 * sports ground it feeds the crows, but not while an errand waits for E. Everywhere else it means
 * the errand. Help, the README and the hints say the same. Touch screens have a button for each.
 */

/** The rule in words for the player (src/ui/controls.ts). */
export const DOOR_RULE =
  "at a house door you face: go in, or out again; there E is only the door, so step away from it for an errand";
export const CROW_RULE =
  "on the sports ground: throw peanuts to the crows, unless an errand is offered or done; leave the ground first to stop a running errand";

/** The key help of the footer in a house. */
export const INSIDE_CONTROLS =
  "WASD walk · Shift run · drag to look · E at the door go out · M map · U sound · H help";

/** What wants E at the place where the player is. */
export interface KeyWishes {
  /** The door that E opens now. */
  readonly door: "in" | "out" | undefined;
  /** The player is on foot on the sports ground, and the crows are there. */
  readonly crows: boolean;
  /** An errand waits for E: it is offered, asks for a second press or shows its result. */
  readonly errand: boolean;
}

/** True while an errand waits for E (src/missions/director.ts). */
export function errandWaits(
  view: { readonly phase: string; readonly confirming: boolean } | undefined,
): boolean {
  return view !== undefined && (["offered", "finished"].includes(view.phase) || view.confirming);
}

/** What E does now. */
export function useKey({ door, crows, errand }: KeyWishes): "door" | "crows" | "errand" {
  if (door) return "door";
  return crows && !errand ? "crows" : "errand";
}

/** What the hint box says. */
export interface DoorHint extends KeyWishes {
  readonly touch: boolean;
}

export function doorHint({ touch, ...wishes }: DoorHint): string {
  const use = useKey(wishes);
  if (use === "errand") return "";
  if (use === "crows") return touch ? "Tap Feed to feed the crows" : "Press E to feed the crows";
  const { door, errand } = wishes;
  const text = `${touch ? "Tap Door" : "Press E"} to go ${door}`;
  // On a touch screen the errand has a button of its own.
  return errand && !touch ? `${text} · step away from the door for the errand` : text;
}

/** The answer to a key that has no use in a house: the car, the airplane, the picnic and so on. */
export const NOT_INSIDE = "Not in the house: go out first";
