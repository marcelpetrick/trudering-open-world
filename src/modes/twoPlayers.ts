// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-104: opens the race of two on a page that is for it (goTo.ts). The race itself loads only then. */
import type { Feature } from "../game/features";
import { startTime, type TimeOfDay } from "../night/timeOfDay";

export type { Run as RunOfTwo } from "./cityRace/run";

export const WISH = "trudering-open-world.race2";
export const PARAMETER = "race2";

/** True when this page is for the race. */
function isForRace(page: Window): boolean {
  if (new URLSearchParams(page.location.search).has(PARAMETER)) return true;
  try {
    return page.sessionStorage.getItem(WISH) !== null;
  } catch {
    return false;
  }
}

/** The same, and the word in the storage counts once. */
export function wantsRace(page: Window): boolean {
  const wants = isForRace(page);
  try {
    page.sessionStorage.removeItem(WISH);
  } catch {
    // Blocked storage has no word.
  }
  return wants;
}

/**
 * The time with which the page starts. Each race begins by day or at night, by chance; a player alone has
 * the time of the last visit. `?time=` in the address wins, and a browser test without it has the day.
 */
export function timeOfPage(page: Window, stored: TimeOfDay, chance = Math.random) {
  const byChance = isForRace(page) && !page.navigator.webdriver;
  const time = byChance ? (chance() < 0.5 ? "night" : "day") : stored;
  return startTime(page.location.search, time);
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
