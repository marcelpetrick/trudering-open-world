// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: people at the keyboard for the tests: what a test does not give is not there.
import { vi } from "vitest";
import { FREE_ROAM } from "../../../src/modes/rules";
import type { Game } from "../../../src/game/features";
import { NO_TOUCH } from "../../../src/game/input";
import { createPlayerList, type Player } from "../../../src/players/player";
import type { View } from "../../../src/views/view";

/** A player with this place in the list, and what the test needs of them. */
export const fakePlayer = (id: number, parts: object = {}) =>
  Object.assign(Object.create(parts) as Player, { id });
export const fakeView = (player: Player, parts: object = {}) =>
  Object.assign(Object.create(parts) as View, { player });

/** Somebody who holds these keys, and touches nothing. */
export const holding = (...codes: string[]) => ({
  actions: { pressed: new Set(codes), touched: NO_TOUCH },
});
/** The police that give this one case to everybody who asks for theirs (src/police/scene.ts). */
export const lawOf = <T extends object>(police: T) =>
  Object.assign(police, { of: vi.fn<(who: unknown) => T>(() => police) });

/**
 * The game of one player out of one object. It has what belongs to the player, to the view and to the
 * city side by side, and each of the three reads its own there, also what changes later.
 */
export function gameOfOne(parts: object): Game {
  const list = createPlayerList();
  const player = fakePlayer(0, parts);
  list.join(player);
  return Object.assign(Object.create(parts) as Game, {
    ...{ players: list.all, onPlayer: list.onPlayer, views: [fakeView(player, parts)] },
    rules: FREE_ROAM,
  });
}
