// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-099: the tracks of the races: gates on real streets and ground of the shipped map. The table is
 * checked by `tests/unit/race/tracks.real.test.ts`: each gate stands on free ground that the widest
 * vehicle passes, and a way for a car leads from gate to gate.
 */

/** A gate: the middle between its posts (m) and the way through it (radians, 0 is +z). */
export interface Gate {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

export type TrackId = "short" | "long" | "field";

export interface Track {
  readonly id: TrackId;
  /** The length of the way of a careful driver (m). */
  readonly metres: number;
  /** Between the middles of the two posts of a gate (m). */
  readonly width: number;
  /** In the order of the race; the first one is the start line and the finish. */
  readonly gates: readonly Gate[];
}

const track = (
  id: TrackId,
  metres: number,
  width: number,
  rows: readonly (readonly [x: number, z: number, degrees: number])[],
): Track => ({
  id,
  metres,
  width,
  gates: rows.map(([x, z, degrees]) => ({ x, z, heading: (degrees * Math.PI) / 180 })),
});

export const TRACKS: readonly Track[] = [
  // Round the streets near the start.
  track("short", 1060, 10, [
    [62.2, -21.7, 38],
    [142.1, 74.4, 40],
    [119.4, 171.8, -55],
    [2.5, 187.8, -112],
    [-132.5, 109.3, -140],
    [-187.9, 42.6, -140],
    [-124.9, -57.2, 128],
    [-13.8, -117.1, 39],
  ]),
  // Over the wide streets.
  track("long", 3330, 10, [
    [-267.9, 34.8, -65],
    [-344.5, -42, -173],
    [-365.8, -206.6, -172],
    [-457.7, -335, -129],
    [-441.4, -492.1, 166],
    [-381.6, -595.7, 67],
    [-247.1, -518.3, 58],
    [-105.5, -429.8, 58],
    [34.6, -342, 57],
    [178.4, -257.3, 62],
    [329.2, -185.6, 65],
    [472.8, -122.8, 70],
    [642, -77.9, 72],
    [663.5, 44.1, -20],
    [583.7, 88.4, -131],
    [432.6, 97.2, -58],
    [292.3, 189, -56],
    [148.5, 239.5, -108],
    [-9.5, 185.7, -112],
    [-152.5, 85.3, -140],
  ]),
  // Off the road, 8 m past the low end of a wooden ramp.
  track("field", 830, 12, [
    [-840.9, 374.3, 54],
    [-757.6, 432.9, 53],
    [-717.9, 513.2, -8],
    [-754.4, 607.2, -38],
    [-837.4, 661.3, -71],
    [-905.2, 635.3, -133],
    [-940.2, 588.7, -169],
    [-937.4, 513.4, 159],
    [-924.8, 453.5, 167],
  ]),
];
