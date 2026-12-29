// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-105: where the garage of the tank stands: a free lawn beside Kästlenstraße. The test
 * `tests/unit/race/cityCourse.real.test.ts` proves the ground and the way of the tank to the street.
 */

/** The middle of the house, with the door towards `heading` (radians), and the ground that it takes (m). */
export const GARAGE = {
  ...{ x: -61.7, z: -350.1, heading: (59.7 * Math.PI) / 180 },
  ...{ length: 11, width: 6.2 },
  /** The free ground before the door. */
  forecourt: 12,
} as const;
