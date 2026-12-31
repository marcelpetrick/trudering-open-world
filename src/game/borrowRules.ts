// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-101: when the player gets on a standing bicycle by itself, and which of the bicycles that they
 * have left go back to their places. Pure; borrowBike.ts brings the rules into the game.
 */
import type { Box } from "../cars/collision";

interface Spot {
  readonly x: number;
  readonly z: number;
}

/** All in metres where nothing else is said. */
export const BORROW = {
  /**
   * From the player to the body of the bicycle. People walk past the wheels of those beside a walk at
   * 1.1 m, so it is less than that.
   */
  near: 0.9,
  /** The player walks straight up to it: at most so far beside the way to it (radians), and so fast (m/s). */
  aim: (35 * Math.PI) / 180,
  walks: 0.3,
  /** Those so near wait while the player is not free: a house door or the own car can be a little farther. */
  waits: 1.5,
  /** One that waits takes the player only after they have been so far away once. */
  away: 3,
  /** Nobody walks so far in one picture: the player was put there. */
  jump: 4,
  /** So many bicycles may be away from their places. */
  most: 6,
  /** A bicycle goes back only when the player is farther away than this, and nobody sees it. */
  goes: 80,
} as const;

/** From a place to the nearest point of a box: how far it is, and the direction (0 is +z). */
export function wayTo({ x, z }: Spot, box: Box): { readonly gap: number; readonly way: number } {
  const [sin, cos] = [Math.sin(box.heading), Math.cos(box.heading)];
  const [dx, dz] = [x - box.x, z - box.z];
  const inside = (value: number, half: number) => Math.max(-half, Math.min(half, value));
  const along = inside(dx * sin + dz * cos, box.halfLength);
  const aside = inside(dx * cos - dz * sin, box.halfWidth);
  const [toX, toZ] = [along * sin + aside * cos - dx, along * cos - aside * sin - dz];
  return { gap: Math.hypot(toX, toZ), way: Math.atan2(toX, toZ) };
}

/** Somebody on foot; the heading is where they walk to (0 is +z), the speed in m/s. */
export interface OnFoot extends Spot {
  readonly heading: number;
  readonly speed: number;
}

/**
 * The bicycle that the player gets on now: the nearest one that they walk straight up to. `near` are
 * those that stand within `BORROW.away`, and maybe more. `waits` belongs to the player and is kept
 * from call to call: these take them only after they have been away. While the player is not free to
 * get on, each bicycle near them waits.
 */
export function boards<Bike extends { readonly box: Box }>(
  player: OnFoot,
  near: readonly Bike[],
  waits: Set<Bike>,
  free: boolean,
): Bike | undefined {
  for (const bike of waits) if (wayTo(player, bike.box).gap >= BORROW.away) waits.delete(bike);
  let [best, nearest] = [undefined as Bike | undefined, BORROW.near as number];
  for (const bike of near) {
    const { gap, way } = wayTo(player, bike.box);
    if (!free && gap < BORROW.waits) waits.add(bike);
    if (!free || waits.has(bike) || gap > nearest || player.speed < BORROW.walks) continue;
    const turn = way - player.heading;
    if (Math.cos(turn) < Math.cos(BORROW.aim)) continue;
    [best, nearest] = [bike, gap];
  }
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
