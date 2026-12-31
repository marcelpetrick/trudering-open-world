// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the course of the city race on real streets, from docs/split-screen-design.md, section 6. The
 * test `tests/unit/race/cityCourse.real.test.ts` proves the table on the shipped map: each arch is wider
 * than its street, nothing stands in it, and two ways lead from gate 3 to gate 4.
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

/** An arch: the middle of the street, and the way through it. */
export interface CourseGate extends Pose {
  /** The clear way between the posts (m). What drives through it counts. */
  readonly width: number;
  /** The carriageway below, from kerb to kerb (m). */
  readonly road: number;
}

export interface Course {
  /** The best times are kept by it, so it never changes. */
  readonly id: string;
  readonly laps: number;
  /** In the order of the race. The first one is the start and the finish. */
  readonly gates: readonly CourseGate[];
}

/**
 * The clear way of each arch (m), at least one and a half times its street: a car that slides sideways
 * passes beside another one (owner, 2026-12-31). With the posts it is a whole number of the fields on the
 * banner, so they are square (view/arches.ts).
 */
const CLEAR_WAY = 9.5;

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const gate = (x: number, z: number, degrees: number, road: number): CourseGate => ({
  ...{ x, z, road },
  ...{ heading: radians(degrees), width: CLEAR_WAY },
});

export const CITY_COURSE: Course = {
  id: "city",
  laps: 3,
  gates: [
    gate(43, -466.3, -34.1, 6), // Bahnstraße
    gate(-68.3, -290.8, -31.7, 5.2), // Kästlenstraße
    gate(-124.8, -132.5, 52.4, 5.6), // Reiherweg, behind the row of houses
    gate(50.7, -197.9, 138.6, 5.7), // Turnerstraße, between two lamps
    gate(-122.2, -506.9, 146.6, 4.8), // Fährtwegl, behind a pine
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
