// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Whether this session has speed checks (REQ-094), and where. The rules, the picture and the search
 * for the places come after the first picture (inGame.ts).
 */
import type { Feature } from "../../game/features";
import { soloPlayer } from "../../players/player";

/**
 * The number that chooses the places. `?checks=7` in the address gives the same places each time. A
 * browser test without it has no speed checks, so that none of them stands in its way.
 */
export function seedOf(
  address: string,
  webdriver: boolean,
  random: () => number,
): number | undefined {
  const given = new URLSearchParams(address).get("checks") ?? "";
  if (/^\d{1,9}$/.test(given)) return Number(given);
  return webdriver ? undefined : random();
}

const anyNumber = () => crypto.getRandomValues(new Uint32Array(1))[0] as number;

export const speedChecks: Feature = (game) => {
  const { lanes } = game;
  if (game.scenes || !lanes) return;
  const seed = seedOf(location.search, navigator.webdriver, anyNumber);
  if (seed === undefined) return;
  // The first place is near the start of the car, which may be gone when the checks come.
  const { x, z } = soloPlayer(game).play.car;
  game.late.add("speed checks", async () => {
    const { bringChecks } = await import("./inGame");
    bringChecks(game, lanes, seed, { x, z });
  });
};
