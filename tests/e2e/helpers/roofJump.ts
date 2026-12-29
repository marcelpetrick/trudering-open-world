// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-067: a jump over the first ramp that comes down on a parked car. ramps.real.test.ts plays it
// with each type of car, because the data of the streets decide which type stands in a row.

/** The angle (rad) at which the car crosses the way of the ramp. */
const ANGLE = Math.PI / 10;
/**
 * The car crosses the middle line of the ramp here: metres along and across. Farther up, its corner
 * would hit the solid side of the ramp on the way in.
 */
const [ALONG, ACROSS] = [4, -0.3];

/**
 * Where the car starts: metres along the way of the ramp and across it, its turn and speed. Every
 * type of parked car is hit from above at 74 to 81 km/h.
 */
export const JUMP = {
  along: ALONG - 20 * Math.cos(ANGLE),
  across: ACROSS - 20 * Math.sin(ANGLE),
  turn: ANGLE,
  kmh: 77,
} as const;

/** How far (m) along the way of the ramp the parked car stands, in the way of the jump. */
const PARKED = 28;
export const PARKED_AT = { along: PARKED, across: ACROSS + (PARKED - ALONG) * Math.tan(ANGLE) };
