// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-067: a jump over the first ramp that comes down on a parked car. ramps.real.test.ts plays it
// with each type of car, because the data of the streets decide which type stands in a row.

/** The angle (rad) at which the car crosses the way of the ramp. */
const ANGLE = Math.PI / 12;
/** The car crosses the middle line of the ramp near here: metres along and across. */
const [ALONG, ACROSS] = [5, -0.3];

/**
 * Where the car starts: metres along the way of the ramp and across it, its turn and speed. The speed
 * has little margin: at 140 and at 144 km/h the car hits the side of a van.
 */
export const JUMP = {
  along: ALONG - 20 * Math.cos(ANGLE),
  across: ACROSS - 20 * Math.sin(ANGLE),
  turn: ANGLE,
  kmh: 142,
} as const;

/** How far (m) along the way of the ramp the parked car stands, in the way of the jump. */
const PARKED = 46.2;
export const PARKED_AT = { along: PARKED, across: ACROSS + (PARKED - ALONG) * Math.tan(ANGLE) };
