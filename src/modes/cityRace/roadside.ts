// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: where the vehicle of a racer goes who is done: off the road, so that they cannot block the
 * other one from the finish (A-410). Pure; open.ts knows the city.
 */
import type { CourseGate, Place, Pose } from "./course";

export interface Roadside {
  /** The place belongs to the vehicles. */
  readonly onStreet: (x: number, z: number) => boolean;
  /** The vehicle fits there and touches nothing. */
  readonly isFree: (pose: Pose) => boolean;
}

/** So far (m) before and behind an arch the way between its posts stays free. */
const GATEWAY = 3;

/** True on the way through an arch, from post to post: also over the sidewalk (owner, 2026-12-31). */
export function inGateway(gates: readonly CourseGate[], { x, z }: Place): boolean {
  return gates.some((gate) => {
    const [sin, cos] = [Math.sin(gate.heading), Math.cos(gate.heading)];
    const [dx, dz] = [x - gate.x, z - gate.z];
    const [along, across] = [dx * sin + dz * cos, dx * cos - dz * sin];
    return Math.abs(along) <= GATEWAY && Math.abs(across) <= gate.width / 2;
  });
}

/** So far (m) it looks along the street and to each side of it, and in such steps. */
const LOOK = { along: 60, aside: 16, step: 2 } as const;

const steps = (most: number) =>
  Array.from({ length: Math.floor(most / LOOK.step) + 1 }, (_, index) => index * LOOK.step);
const both = (most: number) =>
  steps(most).flatMap((metres) => (metres === 0 ? [0] : [metres, -metres]));
/** Ahead and to the left (m), the nearest first. */
const OFFSETS = both(LOOK.along)
  .flatMap((ahead) => both(LOOK.aside).map((left) => [ahead, left] as const))
  .toSorted((a, b) => Math.hypot(...a) - Math.hypot(...b));

/** The nearest free place beside the street; undefined when there is none. */
export function roadsideOf(
  { x, z, heading }: Pose,
  { length, width }: { readonly length: number; readonly width: number },
  { onStreet, isFree }: Roadside,
): Pose | undefined {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  const at = (ahead: number, left: number, from: { x: number; z: number } = { x, z }) => ({
    x: from.x + ahead * sin + left * cos,
    z: from.z + ahead * cos - left * sin,
  });
  const beside = (middle: { x: number; z: number }) =>
    [-length / 2, 0, length / 2].every((ahead) =>
      [-width / 2, 0, width / 2].every((left) => {
        const corner = at(ahead, left, middle);
        return !onStreet(corner.x, corner.z);
      }),
    );
  for (const [ahead, left] of OFFSETS) {
    const middle = at(ahead, left);
    if (beside(middle) && isFree({ ...middle, heading })) return { ...middle, heading };
  }
  return undefined;
}
