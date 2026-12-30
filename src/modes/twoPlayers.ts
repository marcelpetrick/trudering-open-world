// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-104: opens the race of two on a page that is for it (goTo.ts). The race itself loads only then. */
import type { Feature } from "../game/features";

export type { Run as RunOfTwo } from "./cityRace/run";

export const WISH = "trudering-open-world.race2";
export const PARAMETER = "race2";

/** True when this page is for the race; the word in the storage counts once. */
export function wantsRace(page: Window): boolean {
  if (new URLSearchParams(page.location.search).has(PARAMETER)) return true;
  try {
    const wish = page.sessionStorage.getItem(WISH);
    page.sessionStorage.removeItem(WISH);
    return wish !== null;
  } catch {
    return false;
  }
}

export const twoPlayers: Feature = (game) => {
  if (game.scenes || !wantsRace(window)) return;
  const race = import("./cityRace/open")
    .then(({ openCityRace }) => openCityRace(game, window))
    .catch((error: unknown) => {
      game.guard.missing(`The race does not load: ${String(error)}`);
    });
  // The late parts after it ask for its rules.
  game.late.add("race of two", () => race);
};
