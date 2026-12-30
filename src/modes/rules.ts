// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: what the mode of now allows. A part asks for a rule, such as `game.rules.repair`, and
 * never for the mode. Another mode is another table. Read `game.rules` when you need it and do not
 * keep it: the mode may change.
 */
import type { VehicleSpec } from "../car/spec";
import { ACTION_IDS, SEATS, type ActionId } from "../game/actionTable";
import type { Seat } from "../game/play";

type Chased = Pick<VehicleSpec, "maxSpeed" | "camera">;

export interface Rules {
  /** The player can repair a vehicle, by key and in the shop. */
  readonly repair: boolean;
  /** After an explosion a new car comes, and the player goes on in it. */
  readonly newCarAfterWreck: boolean;
  /** Vehicles that players have left go away when they are too many. */
  readonly clearsCars: boolean;
  /** Each vehicle has a charge of the boost of its own. Without it the charge is that of the player. */
  readonly boostInVehicle: boolean;
  /** There are races against the clock (REQ-099). */
  readonly races: boolean;
  /** The police chase a player, and measure how fast they drive. */
  readonly police: boolean;
  /** The police ask a question after a catch, and may take the vehicle away. */
  readonly question: boolean;
  /**
   * What the camera behind a vehicle goes by. A part of the picture that is low and wide needs a flatter
   * view than the one that the vehicle asks for.
   */
  readonly chase: (vehicle: Chased) => Chased;
  /** Where a player can be. */
  readonly seats: ReadonlySet<Seat>;
  /** What a key can do. */
  readonly actions: ReadonlySet<ActionId>;
}

/** One player in the open city: everything goes. */
export const FREE_ROAM: Rules = {
  ...{ repair: true, newCarAfterWreck: true, clearsCars: true, boostInVehicle: false },
  ...{ races: true, police: true, question: true },
  chase: (vehicle) => vehicle,
  ...{ seats: new Set(SEATS), actions: new Set(ACTION_IDS) },
};

/**
 * The mode of now. `rules` stays one object whose values change, so a part may hold it and never asks
 * an old one. While the mode is `paused` no step runs, and the pictures go on.
 */
export function createMode(asks = () => false) {
  const rules = { ...FREE_ROAM };
  return {
    rules: rules,
    paused: false,
    /** No step runs: a pause, or the police wait for an answer (REQ-100). The pictures say nothing about the speed. */
    get still(): boolean {
      return this.paused || asks();
    },
    enter(next: Rules) {
      Object.assign(rules, next);
    },
  };
}
export type ModeOfNow = ReturnType<typeof createMode>;
