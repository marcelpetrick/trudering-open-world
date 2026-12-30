// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-099: brings the races into the game, after its first picture. The scenes of the tests have none. */
import type { Feature } from "../game/features";

export const races: Feature = (game) => {
  if (game.scenes) return;
  game.late.add("races", async () => {
    if (!game.rules.races) return;
    const { openRace } = await import("./open");
    await openRace(game, window.document, () => window.localStorage);
  });
};
