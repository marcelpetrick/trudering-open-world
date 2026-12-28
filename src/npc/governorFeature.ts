// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-091: brings the part that watches the time (governor.ts) into the game, after its first picture.
 * Without it the crowd and the traffic keep the numbers of the start.
 */
import type { Game } from "../game/features";

/**
 * Whether the numbers follow the time of the computer. They are fixed in a profiling run, which chooses
 * its own, and in a browser that a test drives, unless it asks with `?crowd=auto`.
 */
export function followsTime(address: string, driven: boolean): boolean {
  const query = new URLSearchParams(address);
  return !query.has("profile") && (!driven || query.get("crowd") === "auto");
}

/** The scenes of the tests, and a game without people, do without it. */
export function crowdGovernor(game: Game) {
  if (game.scenes || !game.people()) return;
  if (!followsTime(location.search, navigator.webdriver)) return;
  game.late.add("the size of the crowd", async () => {
    const { openGovernor } = await import("./governor");
    openGovernor(game);
  });
}
