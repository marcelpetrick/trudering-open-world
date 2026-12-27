// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-087, REQ-088: brings the life of the streets into the game, after its first picture. The scenes
 * of the tests, and a game without people, have none.
 */
import type { Feature } from "../../game/features";

export const streetLife: Feature = (game) => {
  if (game.scenes || !game.people()) return;
  game.late.add("the life of the streets", async () => {
    const { openStreetLife } = await import("./open");
    openStreetLife(game);
  });
};
