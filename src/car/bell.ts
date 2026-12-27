// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-093, REQ-086: the bell of the bicycle. The horn key and its touch button will press it when the
 * table of the actions is there; until then only the tests do, through their view of the game.
 */
import type { Feature, Game } from "../game/features";

export function createBell(game: Pick<Game, "seat" | "held" | "audio" | "play">) {
  /** The player rides, and the police do not hold them. */
  const allowed = () => game.seat() === "bicycle" && !game.held();
  return {
    allowed,
    /** One press rings once, however long it lasts. The cat hears it also when the sound is off. */
    press() {
      if (!allowed()) return;
      game.audio.ownHorn("bicycle");
      game.play.vehicle.ring?.();
    },
    release() {
      game.audio.ownHorn(undefined);
    },
  };
}

export const bell: Feature = (game) => {
  if (game.scenes) return;
  game.view.add({ bell: createBell(game) });
};
