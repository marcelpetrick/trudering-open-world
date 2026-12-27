// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-065, REQ-070, A-64: the one rule of the key E, which opens doors, throws peanuts to the crows
 * and works the errands (REQ-050). At a door that the player can open, E means the door. On the
 * sports ground it feeds the crows, but not while an errand waits for E. Everywhere else it means
 * the errand. Help, the README and the hints say the same. Touch screens have a button for each.
 */

import { say } from "../text/language";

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
  const texts = say().door;
  const by = touch ? "touch" : "keys";
  if (use === "crows") return texts.feed[by];
  const inwards = wishes.door === "in";
  // On a touch screen the errand has a button of its own.
  if (wishes.errand && !touch) return inwards ? texts.inFirst : texts.outFirst;
  return (inwards ? texts.in : texts.out)[by];
}
