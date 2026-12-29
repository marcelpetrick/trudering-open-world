// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-105: the tank garage as a feature of the game. This small part is in the code of the start; the
 * garage itself (open.ts) loads after the first picture.
 */
import type { Feature } from "../../game/features";

export const tankGarage: Feature = (game) => {
  // The scenes have none, so their reference pictures stay the same.
  if (game.scenes) return;
  game.late.add("tank garage", async () => {
    const { openGarage } = await import("./open");
    openGarage(game);
  });
};
