// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-086, REQ-093: B and its touch button sound the horn of what the player uses now, on the bicycle
 * the bell. The table of the actions (actions.ts) makes one press of a held key and ends it when the
 * key goes up or the seat changes; here is only which horn it is, and who takes notice of it.
 */
import type { HornId } from "../audio/ownHorn";
import { pressSiren } from "../car/ownSiren";
import { soloPlayer } from "../players/player";
import type { ButtonText } from "./actionTable";
import type { Game } from "./features";
import type { Seat } from "./play";

/** On foot, under the parachute and in a house there is no horn (A-86). */
type Honking = Exclude<Seat, "walk" | "chute" | "inside">;

/** A new vehicle does not compile without its horn here. */
export const HORN_OF: Readonly<Record<Honking, HornId>> = {
  ...{ hatchback: "hatchback", buggy: "buggy", tank: "tank", bus: "bus", bicycle: "bicycle" },
  ...{ fly: "airplane", pogo: "pogo" },
};

const BELL: ButtonText = { name: "bell", label: "bell" };
const SIREN: ButtonText = { name: "siren", label: "siren" };

export function installHonk(game: Game) {
  // A person who turns would change the pictures of the scenes of the tests.
  if (game.scenes) return;
  const player = soloPlayer(game);
  const { play } = player;
  const nothing = () => undefined;
  /** Who sees or hears it. An error there leaves the horn itself as it is (REQ-080). */
  const notice = game.guard.part("honk", { off: nothing, restart: nothing });
  const rides = () => player.seat() === "bicycle";
  /**
   * REQ-098: a car of the street has a horn of its own, and the police car its siren. In the airplane
   * and on the pogo stick it only stands there.
   */
  function hornOfCar() {
    const { spec } = play.vehicle;
    return player.seat() === spec.id ? spec.horn : undefined;
  }

  player.actions.give("honk", {
    allowed() {
      const seat = player.seat();
      // The wreck of the car does not matter to who flies or jumps beside it.
      return seat === "fly" || seat === "pogo" || play.session.wreck === undefined;
    },
    text: () => (rides() ? BELL : hornOfCar() === "siren" ? SIREN : undefined),
    press() {
      // The table lets a press through only in these seats.
      const seat = player.seat() as Honking;
      const own = hornOfCar();
      if (own === "siren") pressSiren(play.vehicle);
      else game.audio.ownHorn(own ?? HORN_OF[seat]);
      // Also while the sound is off.
      notice.run(() => {
        if (rides()) play.vehicle.ring?.();
        const { x, z, height } = player.place();
        game.people()?.honk(x, z, height);
      }, undefined);
    },
    release() {
      game.audio.ownHorn(undefined);
    },
  });
}
