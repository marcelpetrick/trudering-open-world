// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-102: the garden ponds between the edge of the map and 150 m inside, as [x, z, radius] (m). They
 * come from the water in landclass.png (class 4). That picture is too large to read for so few places,
 * so they stand here; landing.real.test.ts compares them with it and fails when the map changes.
 */
export const PONDS: readonly (readonly [x: number, z: number, radius: number])[] = [
  [-2598, -1228, 4.5],
  [-2575, -1216, 5],
  [151.5, -926, 5],
  [217.5, -852, 2.5],
  [-2927.5, -808, 8.5],
  [-2989, -430, 4.5],
  [-971, -257.5, 6.5],
  [850, -205.5, 4],
  [841.5, -179.5, 5.5],
  [829, -166.5, 5],
  [968.5, -130, 5],
  [-2757, -109, 6.5],
  [-2818.5, -98.5, 6.5],
  [-2310, 346, 5],
  [-2314.5, 360.5, 4],
  [-2326, 400.5, 4],
  [310, 833.5, 5],
  [343, 840.5, 5],
  [491.5, 852, 4],
  [-94, 892.5, 5],
  [315.5, 899, 5],
  [-129.5, 916, 4],
  [-1918, 1191.5, 3.5],
  [-1861.5, 1208.5, 4.5],
  [-1902.5, 1333.5, 6],
  [-1492, 1353, 5],
  [-1303, 1363, 4],
  [-1329, 1377, 7.5],
  [-1603, 1409, 5],
  [-1601, 1437, 6],
];

/** True when a round thing at a place touches no pond. */
export const isDry = (x: number, z: number, radius: number) =>
  PONDS.every(([px, pz, reach]) => Math.hypot(px - x, pz - z) >= reach + radius);
