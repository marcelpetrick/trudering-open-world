// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: what the mode of now allows. A part asks for a rule, such as `game.rules.repair`, and
 * never for the mode. Another mode is another table. Read `game.rules` when you need it and do not
 * keep it: the mode may change.
 */
import { ACTION_IDS, SEATS, type ActionId } from "../game/actionTable";
import type { Seat } from "../game/play";

export interface Rules {
  /** The player can repair a vehicle, by key and in the shop. */
  readonly repair: boolean;
  /** After an explosion a new car comes, and the player goes on in it. */
  readonly newCarAfterWreck: boolean;
  /** Each vehicle has a charge of the boost of its own. Without it the charge is that of the player. */
  readonly boostInVehicle: boolean;
  /** The police ask a question after a catch, and may take the vehicle away. */
  readonly question: boolean;
  /** Where a player can be. */
  readonly seats: ReadonlySet<Seat>;
  /** What a key can do. */
  readonly actions: ReadonlySet<ActionId>;
}

/** One player in the open city: everything goes. */
export const FREE_ROAM: Rules = {
  ...{ repair: true, newCarAfterWreck: true, question: true, boostInVehicle: false },
  ...{ seats: new Set(SEATS), actions: new Set(ACTION_IDS) },
};
