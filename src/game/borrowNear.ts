// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-101: the bicycles to borrow as a feature of the game. This small part is in the code of the
 * start; the bicycles themselves (borrowBike.ts) load after the first picture.
 */
import type { Game } from "./features";

export function bikesToBorrow(game: Game) {
  // The scenes have none, so their reference pictures stay the same.
  if (game.scenes) return;
  game.late.add("bicycles to borrow", async () => {
    const { openBikes } = await import("./borrowBike");
    const bikes = await openBikes(game, game.borrowing);
    // It counts as loading until then, so no shader stops the game at the first bicycle.
    await bikes?.shaded;
  });
}
