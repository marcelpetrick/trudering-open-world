// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: what a mode allows (docs/split-screen-design.md, section 3.3), and the rules of the city race. A
 * part of the game asks for a rule and never for the mode.
 */
import type { ActionId } from "../../game/actionTable";
import type { Seat } from "../../game/play";

export interface Rules {
  /** By key and in the workshop, for every vehicle that the player drives. */
  readonly repair: boolean;
  /** A new car comes by itself after a wreck. Without it the driver gets out. */
  readonly newCarAfterWreck: boolean;
  /** Each vehicle has a charge of the boost of its own. */
  readonly boostInVehicle: boolean;
  /** The police ask a question after a catch, and may keep the car. */
  readonly question: boolean;
  readonly seats: ReadonlySet<Seat>;
  readonly actions: ReadonlySet<ActionId>;
}

/** The owner lists the keys of the race and the ways to go on; everything else is off. */
export const CITY_RACE_RULES: Rules = {
  ...{ repair: false, newCarAfterWreck: false, question: false, boostInVehicle: true },
  seats: new Set(["walk", "hatchback", "buggy", "tank", "bus", "bicycle"]),
  // Giving up and the pause get their actions with the keys of red and blue (section 5.1).
  actions: new Set(["move", "turn", "run", "boost", "handbrake", "enter", "use", "sound"]),
};
