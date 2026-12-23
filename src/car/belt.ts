// SPDX-License-Identifier: GPL-3.0-or-later
/** The path of a tank track (REQ-058): a tight belt around the wheels of one side. */

/** A wheel seen from the side; the radius reaches to the middle of the track links. */
export interface BeltWheel {
  readonly z: number;
  readonly y: number;
  readonly radius: number;
}

export interface BeltSpot {
  readonly z: number;
  readonly y: number;
  /** Direction of travel in radians: 0 is forwards (+z), a quarter turn is up. */
  readonly angle: number;
}

export interface Belt {
  readonly length: number;
  /** The place on the belt after `way` metres; any number, also below 0. */
  at(way: number): BeltSpot;
}

const FULL_TURN = 2 * Math.PI;

/**
 * The belt around the wheels, given in the order in which it runs forwards over the top wheels
 * and back under the others.
 */
export function beltAround(wheels: readonly BeltWheel[]): Belt {
  const next = (index: number) => wheels[(index + 1) % wheels.length] as BeltWheel;
  // The straight run from each wheel to the next one: its direction and length.
  const runs = wheels.map((wheel, index) => {
    const to = next(index);
    const [dz, dy] = [to.z - wheel.z, to.y - wheel.y];
    const lean = Math.asin((to.radius - wheel.radius) / Math.hypot(dz, dy));
    return {
      angle: Math.atan2(dy, dz) + lean,
      length: Math.sqrt(dz * dz + dy * dy - (to.radius - wheel.radius) ** 2),
    };
  });
  // Each wheel first bends the belt from the run before it to the run after it.
  const parts = wheels.map((wheel, index) => {
    const before = runs[(index + wheels.length - 1) % wheels.length] as (typeof runs)[number];
    const run = runs[index] as (typeof runs)[number];
    const bend = (before.angle - run.angle + 2 * FULL_TURN) % FULL_TURN;
    return { wheel, run, start: before.angle, bend, arc: bend * wheel.radius };
  });
  const length = parts.reduce((sum, { arc, run }) => sum + arc + run.length, 0);
  return {
    length,
    at(way) {
      let left = ((way % length) + length) % length;
      let index = 0;
      let part = parts[0] as (typeof parts)[number];
      while (left > part.arc + part.run.length && index < parts.length - 1) {
        left -= part.arc + part.run.length;
        part = parts[++index] as (typeof parts)[number];
      }
      const { wheel, start, bend, arc } = part;
      const angle = left < arc ? start - left / wheel.radius : start - bend;
      const along = Math.max(0, left - arc);
      return {
        z: wheel.z - Math.sin(angle) * wheel.radius + Math.cos(angle) * along,
        y: wheel.y + Math.cos(angle) * wheel.radius + Math.sin(angle) * along,
        angle,
      };
    },
  };
}
