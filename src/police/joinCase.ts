// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the police of one more player: police cars, officers and a banner of their own. Only a game
 * with two players loads this file, with `import()`, so the start code does not grow.
 */
import type { Game } from "../game/features";
import { createRng } from "../rng";
import { markMovers } from "../shadows";
import { createPoliceBanner } from "../ui/policeBanner";
import { createArrestStage } from "./arrestStage";
import type { PoliceCase, PoliceGame } from "./scene";
import { createSquad } from "./squad";

export interface JoinedCase {
  readonly own: PoliceCase;
  /** The player leaves the game: they are free at once, and the police cars drive off. */
  leave(): void;
}

/**
 * `host` is the game as this player has it (`PoliceGame` in case.ts says what that is). Its `bodiesNow`
 * has the vehicles of all players. `notices` is the lane of the notices in their view.
 */
export function joinPolice(
  game: Pick<Game, "police" | "lanes" | "grid" | "groundAt" | "world" | "join">,
  host: PoliceGame,
  notices: HTMLElement,
): JoinedCase {
  const { police, lanes, world } = game;
  const { id } = host.who;
  // Without the lanes nobody has a chase (REQ-080).
  if (!lanes) {
    const none = { squad: undefined, stage: undefined, banner: undefined };
    return { own: police.join(host, none), leave: () => police.leave(host) };
  }
  // The first player has the numbers of 2 (src/city/open.ts).
  const random = createRng(2 + id);
  const squad = createSquad({
    ...{ graph: lanes, contains: world.area.contains, grid: () => game.grid() },
    heightAt: (x, z) => game.groundAt(x, z),
    pick: (count) => random.int(count),
  });
  squad.warmUp(host.player());
  const page = notices.ownerDocument;
  const stage = createArrestStage(page.createElement("canvas"));
  markMovers(stage.group);
  const takeOut = game.join(stage.group);
  const name = `police-banner-${id + 1}`;
  const banner = createPoliceBanner(notices, name);
  return {
    own: police.join(host, { squad, stage, banner }),
    leave() {
      police.leave(host);
      takeOut();
      page.getElementById(name)?.remove();
    },
  };
}
