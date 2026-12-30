// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-101: when the player gets on a standing bicycle by itself, and which of the bicycles that they
 * have left go back to their places. Pure; borrowBike.ts brings the rules into the game.
 */

interface Spot {
  readonly x: number;
  readonly z: number;
}

/** All in metres, but `most`, the number of bicycles away from their places. */
export const BORROW = {
  /** From the player to the body of the bicycle. */
  near: 1.2,
  /** The player must have been so far away once, before a bicycle takes them. */
  away: 3,
  /** Nobody walks so far in one picture: the player was put there. */
  jump: 4,
  most: 6,
  /** A bicycle goes back only when the player is farther away than this, and nobody sees it. */
  goes: 80,
} as const;

/** A bicycle that takes the player only after they have been away from it. */
export interface Ready {
  ready: boolean;
}

/**
 * The bicycle that the player gets on now. `gaps` are the distances to the bodies of the bicycles.
 * While the player is not free to get on, each bicycle near them waits until they have been away.
 */
export function boards<Bike extends Ready>(
  bikes: readonly Bike[],
  gaps: readonly number[],
  free: boolean,
): Bike | undefined {
  let [best, nearest] = [undefined as Bike | undefined, BORROW.near as number];
  bikes.forEach((bike, index) => {
    const gap = gaps[index] as number;
    if (gap >= BORROW.away) bike.ready = true;
    else if (!free) bike.ready = false;
    if (!free || !bike.ready || gap > nearest) return;
    [best, nearest] = [bike, gap];
  });
  return best;
}

/**
 * The bicycles that go back to their places now: each one that was knocked over, and the oldest of
 * those that are too many. `moved` begins with the oldest. Nobody sees one go or come.
 */
export function goBack<
  Bike extends { readonly at: Spot; readonly home: Spot; readonly down: boolean },
>(
  moved: readonly Bike[],
  players: readonly Spot[],
  canSee: (x: number, z: number) => boolean,
): readonly Bike[] {
  const unseen = ({ x, z }: Spot) =>
    players.every((player) => Math.hypot(x - player.x, z - player.z) > BORROW.goes) &&
    !canSee(x, z);
  const tooMany = moved.length - BORROW.most;
  return moved.filter(
    ({ at, home, down }, index) => (down || index < tooMany) && unseen(at) && unseen(home),
  );
}
