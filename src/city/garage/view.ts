// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-105: the camera behind a tank that stands before the garage. Its usual place is in the house, or
 * behind it in the race. So it comes nearer, to a place before the door and under the lamp. On the way
 * to the street it goes over to the usual view without a jump. Pure: the same places always give the
 * same view, and far from the door it is the usual one itself.
 */
import type { ChaseCameraState } from "../../car/camera";
import { tank as tankSpec } from "../../car/spec";
import { HOUSE, seenFromHouse, TANK_OUT } from "./site";

const FRONT = HOUSE.length / 2;
/** Here (m from the middle of the house) the eye is clear of the roof, the sign and the door box. */
const EYE = FRONT + 0.8;
/** For each metre of the tank the eye goes on so far, so it sets off softly. */
const GOES = 0.2;
/** There it stands so far (m) over the point that it looks at: over the turret, and under the lamp. */
const OVER = 3.75;
/** In the last metres of the way back it goes to its usual height. */
const DOWN = 5;
/** For each metre that the eye comes nearer it looks so much farther ahead. */
const LEAD = 0.5;
/** Seen from the tank, the house ends so far (m) beside its middle; the view changes over the next. */
const SIDE = HOUSE.width / 2 + 0.6;
const BESIDE = 7;
/** A tank that rolls back is in the doorway from here on, and has the usual view again from there. */
const DOORWAY = FRONT + tankSpec.length / 2;
const BACK = FRONT + 1;

/** From 0 to 1, with a soft start and a soft end. */
function soft(share: number): number {
  const part = Math.min(1, Math.max(0, share));
  return part * part * (3 - 2 * part);
}

/** `rear` is the usual view behind the tank; without the garage in its way it comes back as it is. */
export function beforeGarage<View extends Pick<ChaseCameraState, "position" | "lookAt">>(
  rear: View,
  tank: { readonly x: number; readonly z: number },
): View {
  const { position, lookAt } = rear;
  const [at, eye] = [seenFromHouse(tank), seenFromHouse(position)];
  const line = EYE + GOES * Math.max(0, at.along - TANK_OUT);
  if (at.along <= BACK || eye.along >= line) return rear;
  // Where the way from the tank to the eye comes to the house.
  const share = (at.along - line) / (at.along - eye.along);
  const across = Math.abs(at.across + (eye.across - at.across) * share);
  const hidden = soft((at.along - BACK) / (DOORWAY - BACK)) * (1 - soft((across - SIDE) / BESIDE));
  if (hidden === 0) return rear;
  const nearer = hidden * (1 - share);
  const [dx, dz] = [tank.x - position.x, tank.z - position.z];
  const metres = nearer * Math.hypot(dx, dz);
  return {
    ...rear,
    position: {
      x: position.x + nearer * dx,
      y: position.y + soft(metres / DOWN) * (lookAt.y + OVER - position.y),
      z: position.z + nearer * dz,
    },
    lookAt: { ...lookAt, x: lookAt.x + LEAD * nearer * dx, z: lookAt.z + LEAD * nearer * dz },
  };
}
