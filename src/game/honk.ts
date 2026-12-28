// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-086, REQ-093: B and its touch button sound the horn of what the player uses now, on the bicycle
 * the bell. The table of the actions (actions.ts) makes one press of a held key and ends it when the
 * key goes up or the seat changes; here is only which horn it is, and who takes notice of it.
 */
import type { HornId } from "../audio/ownHorn";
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

export function installHonk(game: Game) {
  // A person who turns would change the pictures of the scenes of the tests.
  if (game.scenes) return;
  const { play } = game;
  const nothing = () => undefined;
  /** Who sees or hears it. An error there leaves the horn itself as it is (REQ-080). */
  const notice = game.guard.part("honk", { off: nothing, restart: nothing });
  const rides = () => game.seat() === "bicycle";

  game.actions.give("honk", {
    allowed() {
      const seat = game.seat();
      // The wreck of the car does not matter to who flies or jumps beside it.
      return seat === "fly" || seat === "pogo" || play.session.wreck === undefined;
    },
    text: () => (rides() ? BELL : undefined),
    press() {
      // The table lets a press through only in these seats.
      game.audio.ownHorn(HORN_OF[game.seat() as Honking]);
      // Also while the sound is off.
      notice.run(() => {
        if (rides()) play.vehicle.ring?.();
        const { x, z, height } = game.player();
        game.people()?.honk(x, z, height);
      }, undefined);
    },
    release() {
      game.audio.ownHorn(undefined);
    },
  });
}
