// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the course of the city race on real streets, from docs/split-screen-design.md, section 6. The
 * test `tests/unit/race/cityCourse.real.test.ts` proves the table on the shipped map: each arch spans its
 * street from kerb to kerb, every vehicle passes, and two ways lead from gate 3 to gate 4.
 */

/** A place on the ground (m): x goes east, z goes south. */
export interface Place {
  readonly x: number;
  readonly z: number;
}

/** A place with a direction (radians, 0 is +z and it grows towards +x). */
export interface Pose extends Place {
  readonly heading: number;
}

/** An arch: the middle of the street, the way through it, and the width from kerb to kerb (m). */
export interface CourseGate extends Pose {
  readonly width: number;
}

export interface Course {
  /** The best times are kept by it, so it never changes. */
  readonly id: string;
  readonly laps: number;
  /** In the order of the race. The first one is the start and the finish. */
  readonly gates: readonly CourseGate[];
}

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const gate = (x: number, z: number, degrees: number, width: number): CourseGate => ({
  ...{ x, z, width },
  heading: radians(degrees),
});

export const CITY_COURSE: Course = {
  id: "city",
  laps: 3,
  gates: [
    gate(43, -466.3, -34.1, 6), // Bahnstraße
    gate(-68.3, -290.8, -31.7, 5.2), // Kästlenstraße
    gate(-131.1, -137.4, 52.4, 5.6), // Reiherweg
    gate(54, -201.7, 138.6, 5.7), // Turnerstraße
    gate(-123.7, -504.9, 146.6, 4.8), // Fährtwegl
    gate(-19.9, -534.4, 56.5, 5.3), // Stieglitzweg
  ],
};

/** The nose of a car stands so far before the start line (m). */
const BEFORE_LINE = 1.5;
/** Red stands left of the middle of the street, blue right of it (m). */
const BESIDE_MIDDLE = [1.55, -1.55] as const;

/** Where the cars wait for START, red first, side by side; the length is that of the car (m). */
export function gridOf({ gates }: Course, carLength: number): readonly Pose[] {
  const { x, z, heading } = gates[0] as CourseGate;
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  const back = BEFORE_LINE + carLength / 2;
  return BESIDE_MIDDLE.map((side) => ({
    x: x - back * sin + side * cos,
    z: z - back * cos - side * sin,
    heading,
  }));
}
