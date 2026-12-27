// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-092: the wild animals as a feature of the game. This small part is in the code of the start; the
 * animals themselves (forest.ts) load after the first picture. Without them the woods are empty, and the
 * queue of the late parts says why (REQ-080).
 */
import type { Game } from "../game/features";

export function wildlife(game: Game) {
  // The scenes have no animals, so their reference pictures stay the same.
  if (game.scenes) return;
  game.late.add("wild animals", async () => {
    const { openWildlife } = await import("./forest");
    await openWildlife(game, window);
  });
}
