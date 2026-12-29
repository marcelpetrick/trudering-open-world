// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-078, REQ-098: the horn of each type of car, for the traffic and for the player in one of them. */

/** The two discs of a horn (Hz), and the corner below which they are thin (Hz). */
export interface HornTone {
  readonly hz: readonly [number, number];
  readonly thin: number;
}

/** The horn of a hatchback, and of a type without one of its own. */
export const PLAIN: HornTone = { hz: [435, 535], thin: 420 };
/** By the index of CAR_SHAPES: a small car is high and thin, a van low and full. */
export const HORNS: readonly HornTone[] = [
  PLAIN,
  { hz: [400, 500], thin: 320 }, // saloon
  { hz: [390, 485], thin: 320 }, // estate
  { hz: [330, 415], thin: 180 }, // van
  { hz: [505, 610], thin: 600 }, // small car
  { hz: [350, 440], thin: 200 }, // SUV
  { hz: [300, 375], thin: 150 }, // delivery van
  { hz: [410, 510], thin: 320 }, // taxi
];
