// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the tiles, the small parts of the houses, the streets and the trees are there once, for all
 * views. So they ask for the places of all of them, and the nearest one decides.
 */
export interface Place {
  readonly x: number;
  readonly z: number;
}
/** Whatever looks at the world: a camera. */
export interface Eye {
  readonly position: Place;
}
/** One view: nobody looks beside it. */
export const NOBODY: readonly Eye[] = [];

/** The place of the first view and those of the `others`. */
export const placesOf = (x: number, z: number, others = NOBODY): readonly Place[] => [
  { x, z },
  ...others.map(({ position }) => ({ x: position.x, z: position.z })),
];

/** How far the place that has moved the most has moved; Infinity when a view came or went. */
export function travelled(from: readonly Place[], to: readonly Place[]): number {
  if (from.length !== to.length) return Infinity;
  const ways = to.map(({ x, z }, i) => {
    const was = from[i] as Place;
    return Math.hypot(x - was.x, z - was.z);
  });
  return Math.max(...ways);
}

/** The distance from the nearest place. */
export const nearest = <At>(places: readonly At[], distance: (place: At) => number) =>
  Math.min(...places.map(distance));
